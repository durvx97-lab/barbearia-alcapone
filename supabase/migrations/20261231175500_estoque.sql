-- Estoque: quantidade de cada produto e o histórico do que mudou.

-- Vazio = o dono não controla a quantidade deste produto (o site vende normalmente).
alter table public.produtos add column estoque integer check (estoque between 0 and 9999);

create table public.estoque_movimentos (
  id         bigint generated always as identity primary key,
  produto_id bigint not null references public.produtos on delete cascade,
  tipo       text not null check (tipo in ('entrada', 'venda', 'contagem')),
  quantidade integer not null check (quantidade <> 0), -- o que entrou (+) ou saiu (-)
  saldo      integer not null,
  quando     timestamptz not null default now()
);
create index on public.estoque_movimentos (produto_id);
alter table public.estoque_movimentos enable row level security;
revoke all on public.estoque_movimentos from anon, authenticated;

-- O visitante só fica sabendo se acabou, nunca a quantidade.
create or replace function public.site_dados() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'servicos', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'grupo', grupo, 'nome', nome, 'preco', preco, 'minutos', minutos, 'partes', partes)
        order by ordem), '[]') from public.servicos where ativo),
    'produtos', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'nome', nome, 'preco', preco, 'esgotado', estoque is not distinct from 0) order by ordem), '[]') from public.produtos where ativo),
    'profissionais', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'nome', nome) order by ordem), '[]') from public.profissionais where ativo),
    'expediente', (select coalesce(jsonb_agg(jsonb_build_object(
        'dia', dia, 'abre', to_char(abre, 'HH24:MI'), 'fecha', to_char(fecha, 'HH24:MI'))
        order by dia), '[]') from public.expediente));
$$;

create function public.painel_estoque() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  return jsonb_build_object(
    'produtos', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'nome', nome, 'estoque', estoque, 'imagem', imagem) order by ordem, id), '[]') from public.produtos),
    'movimentos', (select coalesce(jsonb_agg(to_jsonb(u) order by u.id desc), '[]') from (
        select m.id, p.nome, m.tipo, m.quantidade, m.saldo, m.quando
        from public.estoque_movimentos m join public.produtos p on p.id = m.produto_id
        order by m.id desc limit 20) u));
end $$;

-- entrada soma, venda tira, contagem põe o número exato (vazio = parar de controlar).
-- Devolve quanto ficou.
create function public.painel_mover_estoque(p_id bigint, p_tipo text, p_quantidade integer default null) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_antes integer;
  v_depois integer;
begin
  perform public._exigir_equipe();
  select estoque into v_antes from public.produtos where id = p_id for update; -- duas vendas juntas entram uma de cada vez
  if not found then
    raise exception 'Este produto não existe mais.';
  end if;
  if p_tipo = 'contagem' then
    v_depois := p_quantidade;
  elsif p_tipo in ('entrada', 'venda') then
    if p_quantidade is null or p_quantidade not between 1 and 9999 then
      raise exception 'Confira a quantidade.';
    end if;
    if p_tipo = 'venda' and v_antes is null then
      raise exception 'Diga primeiro quantas unidades tem deste produto.';
    end if;
    if p_tipo = 'venda' and p_quantidade > v_antes then
      raise exception 'Só tem % em estoque.', v_antes;
    end if;
    v_depois := coalesce(v_antes, 0) + case p_tipo when 'venda' then -p_quantidade else p_quantidade end;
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

revoke execute on function public.painel_estoque(), public.painel_mover_estoque(bigint, text, integer) from public, anon, authenticated;
grant execute on function public.painel_estoque(), public.painel_mover_estoque(bigint, text, integer) to authenticated;
