-- Níveis de acesso e desconto em vendas de produtos.
--   1 funcionário: agenda, folgas e registrar vendas (sem desconto, sem editar nem apagar)
--   2 gerente:     o de cima, mais desconto, editar e apagar vendas, estoque e balanço
--   3 dono:        tudo, inclusive preços, produtos, funcionamento e quem tem acesso

-- Quem já tinha acesso continua podendo tudo; os próximos entram como funcionário.
alter table public.equipe add column nivel smallint not null default 3 check (nivel between 1 and 3);
alter table public.equipe alter column nivel set default 1;

create function public.meu_nivel() returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select nivel::integer from public.equipe where user_id = auth.uid()), 0);
$$;

create function public._exigir_nivel(p_nivel integer) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  if public.meu_nivel() < p_nivel then
    raise exception '%', case p_nivel when 3 then 'Acesso só para o dono.' else 'Acesso só para gerente ou dono.' end
      using errcode = '42501';
  end if;
end $$;

/* ---------- desconto ---------- */

-- Em centavos, sobre o total da venda.
alter table public.vendas add column desconto integer not null default 0;
alter table public.vendas add constraint vendas_desconto_check
  check (desconto >= 0 and desconto <= quantidade::bigint * preco and (desconto = 0 or tipo = 'produto'));

create function public._conferir_desconto(p_tipo text, p_desconto integer, p_total bigint) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_desconto <> 0 and p_tipo <> 'produto' then
    raise exception 'O desconto é só para produtos.';
  end if;
  if p_desconto < 0 or p_desconto > p_total then
    raise exception 'O desconto não pode ser maior que o valor da venda.';
  end if;
end $$;

drop function public._vender(bigint, integer, timestamptz, uuid);
create function public._vender(
  p_id bigint, p_quantidade integer, p_quando timestamptz, p_profissional uuid default null, p_desconto integer default 0
) returns integer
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
  perform public._conferir_desconto('produto', p_desconto, p_quantidade::bigint * v.preco);
  if v.estoque is not null then
    update public.produtos set estoque = v.estoque - p_quantidade where id = p_id;
    insert into public.estoque_movimentos (produto_id, tipo, quantidade, saldo)
    values (p_id, 'venda', -p_quantidade, v.estoque - p_quantidade);
  end if;
  insert into public.vendas (tipo, produto_id, nome, quantidade, preco, desconto, baixou, quando, profissional_id)
  values ('produto', p_id, v.nome, p_quantidade, v.preco, p_desconto, v.estoque is not null, p_quando, p_profissional);
  return v.estoque - p_quantidade;
end $$;

drop function public.painel_registrar(text, text, integer, date, uuid);
create function public.painel_registrar(
  p_tipo text, p_item text, p_quantidade integer, p_dia date default null, p_profissional uuid default null, p_desconto integer default 0
) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_quando timestamptz := now();
  v_desconto integer := coalesce(p_desconto, 0);
begin
  perform public._exigir_equipe();
  if v_desconto <> 0 then
    perform public._exigir_nivel(2);
  end if;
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
    perform public._vender(p_item::bigint, p_quantidade, v_quando, p_profissional, v_desconto);
  elsif p_tipo = 'servico' then
    perform public._conferir_desconto('servico', v_desconto, 0);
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

-- Corrige quantidade, desconto e quem vendeu. O preço de cada um continua o do dia da venda.
create function public.painel_editar_venda(p_id bigint, p_quantidade integer, p_desconto integer, p_profissional uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v public.vendas;
  v_desconto integer := coalesce(p_desconto, 0);
  v_antes integer;
  v_depois integer;
begin
  perform public._exigir_nivel(2);
  select * into v from public.vendas where id = p_id for update;
  if not found then
    raise exception 'Este registro não existe mais.';
  end if;
  if p_quantidade is null or p_quantidade not between 1 and 9999 then
    raise exception 'Confira a quantidade.';
  end if;
  perform public._conferir_desconto(v.tipo, v_desconto, p_quantidade::bigint * v.preco);
  if p_profissional is null and v.tipo = 'servico' then
    raise exception 'Escolha quem fez o serviço.';
  end if;
  if p_profissional is not null and not exists (select 1 from public.profissionais where id = p_profissional) then
    raise exception 'Este profissional não existe mais.';
  end if;
  if v.baixou and p_quantidade <> v.quantidade then
    select estoque into v_antes from public.produtos where id = v.produto_id for update;
    if v_antes is not null then -- vazio: produto removido, ou a quantidade deixou de ser controlada
      v_depois := least(v_antes - (p_quantidade - v.quantidade), 9999);
      if v_depois < 0 then
        raise exception 'Só tem mais % em estoque.', v_antes;
      end if;
      if v_depois <> v_antes then
        update public.produtos set estoque = v_depois where id = v.produto_id;
        insert into public.estoque_movimentos (produto_id, tipo, quantidade, saldo)
        values (v.produto_id, case when v_depois < v_antes then 'venda' else 'estorno' end, v_depois - v_antes, v_depois);
      end if;
    end if;
  end if;
  update public.vendas set quantidade = p_quantidade, desconto = v_desconto, profissional_id = p_profissional where id = p_id;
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
        select v.id, v.profissional_id, v.tipo, v.nome, null::text as cliente, v.quantidade, v.preco, v.desconto,
          v.quantidade * v.preco - v.desconto as total, v.quando
        from public.vendas v where v.quando >= v_de and v.quando < v_ate
        union all
        select null, a.profissional_id, 'servico', i.nome, a.nome, 1, i.preco, 0, i.preco, a.inicio
        from public.agendamentos a join public.agendamento_itens i on i.agendamento_id = a.id
        where a.status = 'concluido' and a.inicio >= v_de and a.inicio < v_ate) r),
    'pendentes', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', a.id, 'profissional_id', a.profissional_id, 'nome', a.nome, 'inicio', a.inicio, 'total', a.total,
          'servicos', (select string_agg(i.nome, ', ') from public.agendamento_itens i where i.agendamento_id = a.id)) order by a.inicio), '[]')
        from public.agendamentos a
        where a.status = 'confirmado' and a.fim < now() and a.inicio >= v_de and a.inicio < v_ate));
end $$;

-- Desfazer um atendimento concluído também é mexer nas vendas.
create or replace function public.painel_status(p_id uuid, p_status text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  if exists (select 1 from public.agendamentos where id = p_id and status = 'concluido' and p_status <> 'concluido' for update) then
    perform public._exigir_nivel(2);
  end if;
  update public.agendamentos set status = p_status where id = p_id;
exception when exclusion_violation then
  raise exception 'Já existe outro cliente nesse horário.';
end $$;

/* ---------- quem tem acesso ---------- */

create function public.painel_equipe() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._exigir_nivel(3);
  return (select jsonb_agg(jsonb_build_object('id', e.user_id, 'email', u.email, 'nivel', e.nivel, 'eu', e.user_id = auth.uid())
      order by e.nivel desc, u.email)
    from public.equipe e join auth.users u on u.id = e.user_id);
end $$;

create function public._exigir_dono_restante() returns void
language plpgsql volatile set search_path = '' as $$
begin
  if not exists (select 1 from public.equipe where nivel = 3) then
    raise exception 'Precisa ficar pelo menos um dono.';
  end if;
end $$;

-- Dá acesso a uma conta que já existe, ou muda o nível dela.
create function public.painel_salvar_acesso(p_email text, p_nivel integer) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  lock table public.equipe in share row exclusive mode; -- dois donos não se rebaixam ao mesmo tempo
  perform public._exigir_nivel(3);
  if p_nivel is null or p_nivel not between 1 and 3 then
    raise exception 'Escolha o nível de acesso.';
  end if;
  -- Só e-mail confirmado: ninguém ganha acesso com o e-mail de outra pessoa.
  select id into v_id from auth.users where lower(email) = lower(btrim(p_email)) and email_confirmed_at is not null;
  if v_id is null then
    raise exception 'Não existe conta confirmada com esse e-mail. Crie a conta no Supabase primeiro.';
  end if;
  insert into public.equipe (user_id, nivel) values (v_id, p_nivel)
  on conflict (user_id) do update set nivel = excluded.nivel;
  perform public._exigir_dono_restante();
end $$;

create function public.painel_remover_acesso(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  lock table public.equipe in share row exclusive mode;
  perform public._exigir_nivel(3);
  delete from public.equipe where user_id = p_id;
  perform public._exigir_dono_restante();
end $$;

/* ---------- troca "é da equipe" pelo nível certo nas funções que já existiam ---------- */

do $troca$
declare
  v record;
  v_def text;
begin
  for v in select * from (values
    (2, 'public.painel_estoque()'), (2, 'public.painel_mover_estoque(bigint,text,integer)'),
    (2, 'public.painel_remover_venda(bigint)'), (2, 'public.painel_balanco(date,date)'),
    (3, 'public.painel_salvar_servico(text,integer,integer,boolean)'), (3, 'public.painel_criar_servico(text,text,integer,integer)'),
    (3, 'public.painel_remover_servico(text)'), (3, 'public.painel_criar_produto(text,integer)'),
    (3, 'public.painel_salvar_produto(bigint,integer,boolean)'), (3, 'public.painel_remover_produto(bigint)'),
    (3, 'public.painel_foto_produto(bigint,text)'), (3, 'public.painel_salvar_expediente(integer,time,time)')
  ) as f(nivel, funcao) loop
    v_def := pg_get_functiondef(v.funcao::regprocedure);
    v_def := replace(v_def, 'v.quantidade * v.preco as total', 'v.quantidade * v.preco - v.desconto as total'); -- só no balanço
    if position('public._exigir_equipe()' in v_def) = 0
      or (v.funcao like '%balanco%' and position('- v.desconto' in v_def) = 0) then
      raise exception 'Não deu para trocar o acesso de %', v.funcao;
    end if;
    execute replace(v_def, 'public._exigir_equipe()', format('public._exigir_nivel(%s)', v.nivel));
  end loop;
end $troca$;

revoke execute on function
  public.meu_nivel(), public._exigir_nivel(integer), public._exigir_dono_restante(),
  public._conferir_desconto(text, integer, bigint),
  public._vender(bigint, integer, timestamptz, uuid, integer),
  public.painel_registrar(text, text, integer, date, uuid, integer),
  public.painel_editar_venda(bigint, integer, integer, uuid),
  public.painel_equipe(), public.painel_salvar_acesso(text, integer), public.painel_remover_acesso(uuid)
from public, anon, authenticated;
grant execute on function
  public.meu_nivel(),
  public.painel_registrar(text, text, integer, date, uuid, integer),
  public.painel_editar_venda(bigint, integer, integer, uuid),
  public.painel_equipe(), public.painel_salvar_acesso(text, integer), public.painel_remover_acesso(uuid)
to authenticated;
