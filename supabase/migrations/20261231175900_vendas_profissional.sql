-- Cada registro guarda quem fez, e o balanço vem aberto por dia, profissional e item.

-- Vazio = venda da barbearia, sem um profissional específico.
alter table public.vendas add column profissional_id uuid references public.profissionais on delete set null;

drop function public._vender(bigint, integer, timestamptz);
create function public._vender(p_id bigint, p_quantidade integer, p_quando timestamptz, p_profissional uuid default null) returns integer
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
  insert into public.vendas (tipo, produto_id, nome, quantidade, preco, baixou, quando, profissional_id)
  values ('produto', p_id, v.nome, p_quantidade, v.preco, v.estoque is not null, p_quando, p_profissional);
  return v.estoque - p_quantidade;
end $$;

drop function public.painel_registrar(text, text, integer, date);
create function public.painel_registrar(
  p_tipo text, p_item text, p_quantidade integer, p_dia date default null, p_profissional uuid default null
) returns void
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
  if p_profissional is not null and not exists (select 1 from public.profissionais where id = p_profissional) then
    raise exception 'Este profissional não existe mais.';
  end if;
  if p_tipo = 'produto' then
    perform public._vender(p_item::bigint, p_quantidade, v_quando, p_profissional);
  elsif p_tipo = 'servico' then
    if p_quantidade is null or p_quantidade not between 1 and 9999 then
      raise exception 'Confira a quantidade.';
    end if;
    if p_profissional is null then
      raise exception 'Escolha quem fez o serviço.';
    end if;
    insert into public.vendas (tipo, nome, quantidade, preco, quando, profissional_id)
    select 'servico', nome, p_quantidade, preco, v_quando, p_profissional from public.servicos where id = p_item;
    if not found then
      raise exception 'Este serviço não existe mais.';
    end if;
  else
    raise exception 'Escolha serviço ou produto.';
  end if;
end $$;

create or replace function public.painel_vendas(p_dia date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_de  timestamptz := p_dia::timestamp at time zone 'America/Sao_Paulo';
  v_ate timestamptz := (p_dia + 1)::timestamp at time zone 'America/Sao_Paulo';
begin
  perform public._exigir_equipe();
  return jsonb_build_object(
    'registros', (select coalesce(jsonb_agg(to_jsonb(r) order by r.quando desc, r.id desc), '[]') from (
        select v.id, v.profissional_id, v.tipo, v.nome, null::text as cliente, v.quantidade, v.quantidade * v.preco as total, v.quando
        from public.vendas v where v.quando >= v_de and v.quando < v_ate
        union all
        select null, a.profissional_id, 'servico', i.nome, a.nome, 1, i.preco, a.inicio
        from public.agendamentos a join public.agendamento_itens i on i.agendamento_id = a.id
        where a.status = 'concluido' and a.inicio >= v_de and a.inicio < v_ate) r),
    'pendentes', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', a.id, 'profissional_id', a.profissional_id, 'nome', a.nome, 'inicio', a.inicio, 'total', a.total,
          'servicos', (select string_agg(i.nome, ', ') from public.agendamento_itens i where i.agendamento_id = a.id)) order by a.inicio), '[]')
        from public.agendamentos a
        where a.status = 'confirmado' and a.fim < now() and a.inicio >= v_de and a.inicio < v_ate));
end $$;

-- Uma linha por dia, profissional e item. O painel filtra e soma sem chamar o banco de novo.
create or replace function public.painel_balanco(p_de date, p_ate date) returns jsonb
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
      select (v.quando at time zone 'America/Sao_Paulo')::date as dia, v.profissional_id, v.tipo, v.nome, v.quantidade, v.quantidade * v.preco as total
      from public.vendas v where v.quando >= v_de and v.quando < v_ate
      union all
      select (a.inicio at time zone 'America/Sao_Paulo')::date, a.profissional_id, 'servico', i.nome, 1, i.preco
      from public.agendamentos a join public.agendamento_itens i on i.agendamento_id = a.id
      where a.status = 'concluido' and a.inicio >= v_de and a.inicio < v_ate
    )
    select jsonb_build_object(
      'linhas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.dia, x.tipo, x.nome), '[]') from (
          select dia, profissional_id, tipo, nome, sum(quantidade) as quantidade, sum(total) as total
          from r group by dia, profissional_id, tipo, nome) x),
      'pendentes', (select coalesce(jsonb_agg(a.profissional_id), '[]') from public.agendamentos a -- um por horário
          where a.status = 'confirmado' and a.fim < now() and a.inicio >= v_de and a.inicio < v_ate)));
end $$;

revoke execute on function
  public._vender(bigint, integer, timestamptz, uuid),
  public.painel_registrar(text, text, integer, date, uuid)
from public, anon, authenticated;
grant execute on function public.painel_registrar(text, text, integer, date, uuid) to authenticated;
