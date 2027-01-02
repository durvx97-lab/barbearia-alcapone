-- Registro diário de serviços e vendas, e o balanço por período.
-- Serviço marcado na agenda entra sozinho quando é concluído (status 'concluido').
-- A tabela vendas guarda o resto: produtos vendidos e serviços de quem chegou sem marcar.

create table public.vendas (
  id         bigint generated always as identity primary key,
  tipo       text not null check (tipo in ('servico', 'produto')),
  produto_id bigint references public.produtos on delete set null,
  nome       text not null,                                    -- cópia: mudar depois não altera o passado
  quantidade integer not null check (quantidade between 1 and 9999),
  preco      integer not null check (preco >= 0),              -- de cada um, em centavos
  baixou     boolean not null default false,                   -- tirou do estoque (desfazer devolve)
  quando     timestamptz not null default now()
);
create index on public.vendas (quando);
alter table public.vendas enable row level security;
revoke all on public.vendas from anon, authenticated;

-- Vendas que já tinham sido anotadas no estoque, com o preço de hoje.
insert into public.vendas (tipo, produto_id, nome, quantidade, preco, baixou, quando)
select 'produto', p.id, p.nome, -m.quantidade, p.preco, true, m.quando
from public.estoque_movimentos m join public.produtos p on p.id = m.produto_id
where m.tipo = 'venda';

alter table public.estoque_movimentos drop constraint estoque_movimentos_tipo_check;
alter table public.estoque_movimentos add constraint estoque_movimentos_tipo_check
  check (tipo in ('entrada', 'venda', 'contagem', 'estorno'));

-- Vende um produto: tira do estoque (se for controlado) e anota a venda. Devolve quanto ficou.
create function public._vender(p_id bigint, p_quantidade integer, p_quando timestamptz) returns integer
language plpgsql volatile set search_path = '' as $$
declare
  v public.produtos;
begin
  select * into v from public.produtos where id = p_id for update; -- duas vendas juntas entram uma de cada vez
  if not found then
    raise exception 'Este produto não existe mais.';
  end if;
  if p_quantidade is null or p_quantidade not between 1 and 9999 then
    raise exception 'Confira a quantidade.';
  end if;
  if p_quantidade > v.estoque then
    raise exception 'Só tem % em estoque.', v.estoque;
  end if;
  if v.estoque is not null then
    update public.produtos set estoque = v.estoque - p_quantidade where id = p_id;
    insert into public.estoque_movimentos (produto_id, tipo, quantidade, saldo)
    values (p_id, 'venda', -p_quantidade, v.estoque - p_quantidade);
  end if;
  insert into public.vendas (tipo, produto_id, nome, quantidade, preco, baixou, quando)
  values ('produto', p_id, v.nome, p_quantidade, v.preco, v.estoque is not null, p_quando);
  return v.estoque - p_quantidade;
end $$;

create or replace function public.painel_mover_estoque(p_id bigint, p_tipo text, p_quantidade integer default null) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_antes integer;
  v_depois integer;
begin
  perform public._exigir_equipe();
  select estoque into v_antes from public.produtos where id = p_id for update;
  if not found then
    raise exception 'Este produto não existe mais.';
  end if;
  if p_tipo = 'venda' then
    if v_antes is null then
      raise exception 'Diga primeiro quantas unidades tem deste produto.';
    end if;
    return public._vender(p_id, p_quantidade, now());
  elsif p_tipo = 'contagem' then
    v_depois := p_quantidade;
  elsif p_tipo = 'entrada' then
    if p_quantidade is null or p_quantidade not between 1 and 9999 then
      raise exception 'Confira a quantidade.';
    end if;
    v_depois := coalesce(v_antes, 0) + p_quantidade;
  else
    raise exception 'Mudança de estoque desconhecida.';
  end if;
  if v_depois not between 0 and 9999 then
    raise exception 'A quantidade precisa ficar entre 0 e 9999.';
  end if;
  update public.produtos set estoque = v_depois where id = p_id;
  if v_depois <> coalesce(v_antes, 0) then
    insert into public.estoque_movimentos (produto_id, tipo, quantidade, saldo)
    values (p_id, p_tipo, v_depois - coalesce(v_antes, 0), v_depois);
  end if;
  return v_depois;
end $$;

-- Anota um serviço (sem horário marcado) ou uma venda. Dia passado entra ao meio-dia.
create function public.painel_registrar(p_tipo text, p_item text, p_quantidade integer, p_dia date default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_quando timestamptz := now();
begin
  perform public._exigir_equipe();
  if p_dia > v_hoje or p_dia < v_hoje - 366 then
    raise exception 'Escolha hoje ou um dia que já passou.';
  end if;
  if p_dia < v_hoje then
    v_quando := (p_dia + time '12:00') at time zone 'America/Sao_Paulo';
  end if;
  if p_tipo = 'produto' then
    perform public._vender(p_item::bigint, p_quantidade, v_quando);
  elsif p_tipo = 'servico' then
    if p_quantidade is null or p_quantidade not between 1 and 9999 then
      raise exception 'Confira a quantidade.';
    end if;
    insert into public.vendas (tipo, nome, quantidade, preco, quando)
    select 'servico', nome, p_quantidade, preco, v_quando from public.servicos where id = p_item;
    if not found then
      raise exception 'Este serviço não existe mais.';
    end if;
  else
    raise exception 'Escolha serviço ou produto.';
  end if;
end $$;

-- Desfaz um registro. Se a venda tirou do estoque, devolve.
create function public.painel_remover_venda(p_id bigint) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v public.vendas;
  v_antes integer;
  v_depois integer;
begin
  perform public._exigir_equipe();
  delete from public.vendas where id = p_id returning * into v;
  if not found or not v.baixou then
    return;
  end if;
  select estoque into v_antes from public.produtos where id = v.produto_id for update;
  if v_antes is null then
    return; -- produto removido, ou a quantidade deixou de ser controlada
  end if;
  v_depois := least(v_antes + v.quantidade, 9999);
  if v_depois <> v_antes then
    update public.produtos set estoque = v_depois where id = v.produto_id;
    insert into public.estoque_movimentos (produto_id, tipo, quantidade, saldo)
    values (v.produto_id, 'estorno', v_depois - v_antes, v_depois);
  end if;
end $$;

-- O que foi feito e vendido em um dia, e os horários que já passaram sem resposta.
create function public.painel_vendas(p_dia date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_de  timestamptz := p_dia::timestamp at time zone 'America/Sao_Paulo';
  v_ate timestamptz := (p_dia + 1)::timestamp at time zone 'America/Sao_Paulo';
begin
  perform public._exigir_equipe();
  return jsonb_build_object(
    'registros', (select coalesce(jsonb_agg(to_jsonb(r) order by r.quando desc, r.id desc), '[]') from (
        select v.id, v.tipo, v.nome, null::text as cliente, v.quantidade, v.quantidade * v.preco as total, v.quando
        from public.vendas v where v.quando >= v_de and v.quando < v_ate
        union all
        select null, 'servico', i.nome, a.nome, 1, i.preco, a.inicio
        from public.agendamentos a join public.agendamento_itens i on i.agendamento_id = a.id
        where a.status = 'concluido' and a.inicio >= v_de and a.inicio < v_ate) r),
    'pendentes', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', a.id, 'nome', a.nome, 'inicio', a.inicio, 'total', a.total,
          'servicos', (select string_agg(i.nome, ', ') from public.agendamento_itens i where i.agendamento_id = a.id)) order by a.inicio), '[]')
        from public.agendamentos a
        where a.status = 'confirmado' and a.fim < now() and a.inicio >= v_de and a.inicio < v_ate));
end $$;

-- Somas de um período (os dois dias entram na conta).
create function public.painel_balanco(p_de date, p_ate date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_de  timestamptz := p_de::timestamp at time zone 'America/Sao_Paulo';
  v_ate timestamptz := (p_ate + 1)::timestamp at time zone 'America/Sao_Paulo';
begin
  perform public._exigir_equipe();
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 366 then
    raise exception 'Confira o período.';
  end if;
  return (
    with r as (
      select v.tipo, v.nome, v.quantidade, v.quantidade * v.preco as total, (v.quando at time zone 'America/Sao_Paulo')::date as dia
      from public.vendas v where v.quando >= v_de and v.quando < v_ate
      union all
      select 'servico', i.nome, 1, i.preco, (a.inicio at time zone 'America/Sao_Paulo')::date
      from public.agendamentos a join public.agendamento_itens i on i.agendamento_id = a.id
      where a.status = 'concluido' and a.inicio >= v_de and a.inicio < v_ate
    )
    select jsonb_build_object(
      'itens', (select coalesce(jsonb_agg(to_jsonb(x) order by x.quantidade desc, x.total desc, x.nome), '[]') from (
          select tipo, nome, sum(quantidade) as quantidade, sum(total) as total from r group by tipo, nome) x),
      'dias', (select coalesce(jsonb_agg(to_jsonb(x) order by x.dia), '[]') from (
          select dia, coalesce(sum(total) filter (where tipo = 'servico'), 0) as servicos,
            coalesce(sum(total) filter (where tipo = 'produto'), 0) as produtos from r group by dia) x),
      'pendentes', (select count(*) from public.agendamentos a
          where a.status = 'confirmado' and a.fim < now() and a.inicio >= v_de and a.inicio < v_ate)));
end $$;

revoke execute on function
  public._vender(bigint, integer, timestamptz),
  public.painel_registrar(text, text, integer, date),
  public.painel_remover_venda(bigint),
  public.painel_vendas(date),
  public.painel_balanco(date, date)
from public, anon, authenticated;
grant execute on function
  public.painel_registrar(text, text, integer, date),
  public.painel_remover_venda(bigint),
  public.painel_vendas(date),
  public.painel_balanco(date, date)
to authenticated;
