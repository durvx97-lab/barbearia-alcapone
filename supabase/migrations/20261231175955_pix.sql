-- Pix antecipado, opcional. O horário já fica marcado sem pagar; quem paga antes ganha
-- o desconto que o dono escolher. Começa desligado.
--
-- Quem fala com o provedor de pagamento é uma função do servidor (Edge Function "pix"), com a
-- chave guardada no Supabase. Ela usa _pix_abrir, _pix_guardar e _pix_pago; o site não alcança essas.

create table public.pix_config (
  id        boolean primary key default true check (id), -- uma linha só
  ativo     boolean not null default false,
  desconto  integer not null default 0 check (desconto between 0 and 50) -- em %
);
insert into public.pix_config default values;

create table public.pagamentos (
  id              uuid primary key default gen_random_uuid(),
  agendamento_id  uuid not null references public.agendamentos(id),
  valor           integer not null check (valor > 0), -- já com o desconto
  desconto        integer not null check (desconto >= 0), -- em centavos
  estado          text not null default 'aguardando' check (estado in ('aguardando', 'pago', 'devolver', 'devolvido')),
  provedor        text unique, -- identificação da cobrança no provedor
  copia           text,        -- Pix copia e cola
  vence           timestamptz not null,
  criado_em       timestamptz not null default now(),
  pago_em         timestamptz
);
create index on public.pagamentos (agendamento_id);
create unique index pagamentos_um_pago on public.pagamentos (agendamento_id) where estado = 'pago';
alter table public.pix_config enable row level security;
alter table public.pagamentos enable row level security;
revoke all on public.pix_config, public.pagamentos from anon, authenticated;

-- Parte do desconto que coube a cada serviço, para vendas e balanço fecharem com o que entrou.
alter table public.agendamento_itens add column desconto integer not null default 0;
alter table public.agendamento_itens add constraint itens_desconto_check check (desconto between 0 and preco);

/* ---------- cobrança (só o servidor) ---------- */

create function public._pix_conta(p_total integer, out valor integer, out desconto integer)
language sql stable security definer set search_path = '' as $$
  select p_total - d, d from (select round(p_total * c.desconto / 100.0)::integer as d from public.pix_config c) x;
$$;

-- Abre a cobrança, ou devolve a que ainda está valendo. Com copia vazio, falta criar no provedor.
create function public._pix_abrir(p_codigo uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  a public.agendamentos;
  c record;
  v public.pagamentos;
begin
  if not (select ativo from public.pix_config) then
    raise exception 'O pagamento pelo site está desligado. Pague na barbearia.';
  end if;
  select * into a from public.agendamentos where codigo = p_codigo for update;
  if not found or a.status <> 'confirmado' or a.inicio <= now() then
    raise exception 'Este horário não pode mais ser pago por aqui.';
  end if;
  if exists (select 1 from public.pagamentos where agendamento_id = a.id and estado = 'pago') then
    raise exception 'Este horário já está pago.';
  end if;
  select * into c from public._pix_conta(a.total);
  if c.valor <= 0 then
    raise exception 'Este horário não tem nada a pagar.';
  end if;
  select * into v from public.pagamentos
  where agendamento_id = a.id and estado = 'aguardando' and copia is not null and valor = c.valor and vence > now() + interval '2 minutes'
  order by criado_em desc limit 1;
  if not found then
    insert into public.pagamentos (agendamento_id, valor, desconto, vence)
    values (a.id, c.valor, c.desconto, now() + interval '30 minutes') returning * into v;
  end if;
  return jsonb_build_object('id', v.id, 'valor', v.valor, 'copia', v.copia, 'vence', v.vence);
end $$;

create function public._pix_guardar(p_id uuid, p_provedor text, p_copia text) returns void
language sql volatile security definer set search_path = '' as $$
  update public.pagamentos set provedor = p_provedor, copia = p_copia where id = p_id and estado = 'aguardando';
$$;

-- Reparte o desconto entre os serviços; a soma sempre bate. Zero desfaz.
create function public._pix_repartir(p_agendamento uuid, p_desconto integer) returns void
language sql volatile security definer set search_path = '' as $$
  update public.agendamento_itens i set desconto = x.ate - x.antes
  from (select servico_id,
      round(p_desconto::numeric * sum(preco) over w / greatest(sum(preco) over (), 1))::integer as ate,
      round(p_desconto::numeric * (sum(preco) over w - preco) / greatest(sum(preco) over (), 1))::integer as antes
    from public.agendamento_itens where agendamento_id = p_agendamento
    window w as (order by servico_id)) x
  where i.agendamento_id = p_agendamento and i.servico_id = x.servico_id;
$$;

-- Chamada quando o provedor confirma. Pode vir repetida.
create function public._pix_pago(p_provedor text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  a public.agendamentos;
  v public.pagamentos;
begin
  select x.* into a from public.agendamentos x join public.pagamentos p on p.agendamento_id = x.id
  where p.provedor = p_provedor for update of x;
  if not found then
    raise exception 'Cobrança desconhecida.';
  end if;
  select * into v from public.pagamentos where provedor = p_provedor for update;
  if v.estado <> 'aguardando' then
    return;
  end if;
  -- Pagou depois de cancelar, ou pagou duas vezes: o dinheiro entrou e precisa voltar.
  if a.status = 'cancelado' or exists (select 1 from public.pagamentos where agendamento_id = a.id and estado = 'pago') then
    update public.pagamentos set estado = 'devolver', pago_em = now() where id = v.id;
    return;
  end if;
  update public.pagamentos set estado = 'pago', pago_em = now() where id = v.id;
  perform public._pix_repartir(a.id, v.desconto);
end $$;

-- Cancelou, venha de onde vier: o pagamento entra na lista de devolver. Desfez o cancelamento: volta a valer.
create function public._pix_cancelamento() returns trigger
language plpgsql volatile security definer set search_path = '' as $$
declare
  v public.pagamentos;
begin
  if new.status = 'cancelado' then
    update public.pagamentos set estado = 'devolver' where agendamento_id = new.id and estado = 'pago';
    if found then
      perform public._pix_repartir(new.id, 0);
    end if;
  else
    select * into v from public.pagamentos where agendamento_id = new.id and estado = 'devolver' order by pago_em limit 1 for update;
    if found then
      update public.pagamentos set estado = 'pago' where id = v.id;
      perform public._pix_repartir(new.id, v.desconto);
    end if;
  end if;
  return null;
end $$;
create trigger pix_cancelamento after update of status on public.agendamentos
  for each row when ((old.status = 'cancelado') <> (new.status = 'cancelado')) execute function public._pix_cancelamento();

/* ---------- o que o cliente vê ---------- */

create function public._pix_do(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('estado', p.estado, 'valor', p.valor) from public.pagamentos p
     where p.agendamento_id = a.id and p.estado <> 'aguardando'
     order by array_position(array['pago', 'devolver', 'devolvido'], p.estado) limit 1),
    (select jsonb_build_object('estado', 'oferta', 'valor', c.valor, 'desconto', f.desconto)
     from public.pix_config f, public._pix_conta(a.total) c
     where f.ativo and a.status = 'confirmado' and a.inicio > now() and c.valor > 0))
  from public.agendamentos a where a.id = p_id;
$$;

/* ---------- painel ---------- */

create function public.painel_salvar_pix(p_ativo boolean, p_desconto integer) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public._exigir_nivel(3);
  if p_ativo is null or p_desconto is null or p_desconto not between 0 and 50 then
    raise exception 'O desconto vai de 0 a 50%%.';
  end if;
  update public.pix_config set ativo = p_ativo, desconto = p_desconto where id;
end $$;

create function public.painel_pix_devolver() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._exigir_nivel(2);
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'valor', p.valor, 'nome', a.nome, 'telefone', a.telefone, 'inicio', a.inicio, 'cancelado', a.status = 'cancelado')
      order by p.pago_em), '[]')
    from public.pagamentos p join public.agendamentos a on a.id = p.agendamento_id where p.estado = 'devolver');
end $$;

create function public.painel_pix_devolvido(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public._exigir_nivel(2);
  update public.pagamentos set estado = 'devolvido' where id = p_id and estado = 'devolver';
  if not found then
    raise exception 'Esta devolução já foi resolvida.';
  end if;
end $$;

-- Trocas em funções que já existem. Se o texto esperado não estiver lá, para tudo.
do $troca$
declare
  v record;
  v_def text;
begin
  for v in select * from (values
    ('public.ver_agendamento(uuid)', '''status'', a.status,', '''status'', a.status, ''pix'', public._pix_do(a.id),'),
    ('public.site_dados()', 'from public.expediente))', 'from public.expediente),
    ''pix'', (select jsonb_build_object(''ativo'', ativo, ''desconto'', desconto) from public.pix_config))'),
    ('public.painel_dia(date)', '''tanto_faz'', a.tanto_faz,', '''tanto_faz'', a.tanto_faz,
        ''pago'', (select p.valor from public.pagamentos p where p.agendamento_id = a.id and p.estado = ''pago''),'),
    ('public.painel_vendas(date)', 'a.nome, 1, i.preco, 0, i.preco,', 'a.nome, 1, i.preco, i.desconto, i.preco - i.desconto,'),
    ('public.painel_balanco(date,date)', 'i.nome, 1, i.preco', 'i.nome, 1, i.preco - i.desconto')
  ) as t(funcao, de, para) loop
    v_def := pg_get_functiondef(v.funcao::regprocedure);
    if (length(v_def) - length(replace(v_def, v.de, ''))) <> length(v.de) then
      raise exception 'Não deu para ajustar %', v.funcao;
    end if;
    execute replace(v_def, v.de, v.para);
  end loop;
end $troca$;

revoke execute on function
  public._pix_conta(integer), public._pix_abrir(uuid), public._pix_guardar(uuid, text, text), public._pix_pago(text),
  public._pix_repartir(uuid, integer), public._pix_cancelamento(), public._pix_do(uuid),
  public.painel_salvar_pix(boolean, integer), public.painel_pix_devolver(), public.painel_pix_devolvido(uuid)
from public, anon, authenticated;
grant execute on function public._pix_abrir(uuid), public._pix_guardar(uuid, text, text), public._pix_pago(text) to service_role;
grant execute on function public.painel_salvar_pix(boolean, integer), public.painel_pix_devolver(), public.painel_pix_devolvido(uuid) to authenticated;
