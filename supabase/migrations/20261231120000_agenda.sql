-- Barbearia Alcapone: agenda.
-- Enviado ao Supabase com "npx supabase db push --remote". Depois de enviado, não edite: crie outra migração.
--
-- As tabelas ficam fechadas (RLS ligado, nenhuma política). Site, painel e app
-- Android usam somente as funções do fim do arquivo, então a regra é uma só.
-- Preços em centavos. Horários sempre no fuso de São Paulo.

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

/* ---------- tabelas ---------- */

create table public.servicos (
  id       text primary key,
  grupo    text not null,
  nome     text not null,
  preco    integer not null check (preco >= 0),
  minutos  integer not null check (minutos between 5 and 480),
  partes   text[],                       -- só nos combos: serviços que ele junta
  ordem    integer not null default 0,
  ativo    boolean not null default true
);

create table public.produtos (
  id     bigint generated always as identity primary key,
  nome   text not null,
  preco  integer not null check (preco >= 0),
  ordem  integer not null default 0,
  ativo  boolean not null default true
);

create table public.profissionais (
  id     uuid primary key default gen_random_uuid(),
  nome   text not null,
  ordem  integer not null default 0,
  ativo  boolean not null default true
);

create table public.expediente (
  dia    smallint primary key check (dia between 0 and 6),  -- 0 = domingo
  abre   time,
  fecha  time,
  check ((abre is null and fecha is null) or (abre is not null and fecha is not null and abre < fecha))
);

create table public.agendamentos (
  id               uuid primary key default gen_random_uuid(),
  codigo           uuid not null unique default gen_random_uuid(),  -- segredo do link do cliente
  profissional_id  uuid not null references public.profissionais(id),
  nome             text not null,
  telefone         text,
  inicio           timestamptz not null,
  fim              timestamptz not null,
  total            integer not null,
  status           text not null default 'confirmado'
                   check (status in ('confirmado', 'concluido', 'faltou', 'cancelado')),
  criado_em        timestamptz not null default now(),
  check (fim > inicio),
  -- O banco recusa dois horários sobrepostos para o mesmo profissional,
  -- mesmo que dois clientes confirmem no mesmo instante.
  constraint sem_sobreposicao exclude using gist (
    profissional_id with =, tstzrange(inicio, fim) with &&
  ) where (status in ('confirmado', 'concluido'))
);
create index on public.agendamentos (inicio);
create index on public.agendamentos (telefone, inicio);

create table public.agendamento_itens (
  agendamento_id  uuid not null references public.agendamentos(id) on delete cascade,
  servico_id      text not null references public.servicos(id),
  nome            text not null,         -- cópia: mudar o preço depois não altera o passado
  preco           integer not null,
  minutos         integer not null,
  primary key (agendamento_id, servico_id)
);

create table public.bloqueios (
  id               uuid primary key default gen_random_uuid(),
  profissional_id  uuid references public.profissionais(id),  -- null = barbearia toda
  inicio           timestamptz not null,
  fim              timestamptz not null,
  motivo           text not null default '',
  check (fim > inicio)
);
create index on public.bloqueios (inicio);

-- Quem pode abrir o painel.
create table public.equipe (
  user_id  uuid primary key references auth.users(id) on delete cascade
);

alter table public.servicos          enable row level security;
alter table public.produtos          enable row level security;
alter table public.profissionais     enable row level security;
alter table public.expediente        enable row level security;
alter table public.agendamentos      enable row level security;
alter table public.agendamento_itens enable row level security;
alter table public.bloqueios         enable row level security;
alter table public.equipe            enable row level security;

revoke all on public.servicos, public.produtos, public.profissionais, public.expediente,
  public.agendamentos, public.agendamento_itens, public.bloqueios, public.equipe
  from anon, authenticated;

/* ---------- funções internas ---------- */

create function public.eh_equipe() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.equipe where user_id = auth.uid());
$$;

create function public._exigir_equipe() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.eh_equipe() then
    raise exception 'Acesso só para a equipe.' using errcode = '42501';
  end if;
end $$;

-- Recebe os serviços pedidos e devolve o que será cobrado:
-- corte + barba vira o combo "Cabelo + barba".
create function public._resolver(p_servicos text[]) returns setof public.servicos
language sql stable security definer set search_path = '' as $$
  with pedido as (
    select distinct unnest(coalesce(s.partes, array[s.id])) as sid
    from public.servicos s where s.ativo and s.id = any(p_servicos)
  ), nucleo as (
    select distinct unnest(s.partes) as sid
    from public.servicos s where s.ativo and s.partes is not null
  ), juntos as (
    select coalesce(array_agg(sid), '{}') as ids from pedido join nucleo using (sid)
  ), combo as (
    select s.id as sid from public.servicos s, juntos j
    where s.ativo and s.partes is not null and s.partes <@ j.ids and s.partes @> j.ids
    limit 1
  )
  select s.* from public.servicos s
  where s.id in (select sid from combo)
     or (s.ativo and s.partes is null and s.id in (select sid from pedido)
         and not (exists (select 1 from combo) and s.id in (select sid from nucleo)))
  order by s.ordem;
$$;

-- Começos possíveis, de 30 em 30 minutos, em que o serviço inteiro cabe.
create function public._livres(p_dia date, p_minutos integer, p_profissional uuid)
returns table (inicio timestamptz, profissional_id uuid)
language sql stable security definer set search_path = '' as $$
  select v.inicio, p.id
  from public.expediente e
  cross join lateral generate_series(
    p_dia + e.abre, p_dia + e.fecha - make_interval(mins => p_minutos), interval '30 minutes'
  ) as g(local_)
  cross join lateral (select
    g.local_ at time zone 'America/Sao_Paulo' as inicio,
    (g.local_ at time zone 'America/Sao_Paulo') + make_interval(mins => p_minutos) as fim
  ) v
  cross join public.profissionais p
  where e.dia = extract(dow from p_dia) and e.abre is not null
    and p_minutos > 0
    and p.ativo and (p_profissional is null or p.id = p_profissional)
    and p_dia <= (now() at time zone 'America/Sao_Paulo')::date + 60
    -- a equipe pode encaixar quem chegou no horário que acabou de começar
    and v.inicio > now() - case when public.eh_equipe() then interval '30 minutes' else interval '0' end
    and not exists (
      select 1 from public.agendamentos a
      where a.profissional_id = p.id and a.status in ('confirmado', 'concluido')
        and a.inicio < v.fim and a.fim > v.inicio)
    and not exists (
      select 1 from public.bloqueios b
      where (b.profissional_id is null or b.profissional_id = p.id)
        and b.inicio < v.fim and b.fim > v.inicio);
$$;

/* ---------- funções do site e do app ---------- */

create function public.site_dados() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'servicos', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'grupo', grupo, 'nome', nome, 'preco', preco, 'minutos', minutos, 'partes', partes)
        order by ordem), '[]') from public.servicos where ativo),
    'produtos', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'nome', nome, 'preco', preco) order by ordem), '[]') from public.produtos where ativo),
    'profissionais', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'nome', nome) order by ordem), '[]') from public.profissionais where ativo),
    'expediente', (select coalesce(jsonb_agg(jsonb_build_object(
        'dia', dia, 'abre', to_char(abre, 'HH24:MI'), 'fecha', to_char(fecha, 'HH24:MI'))
        order by dia), '[]') from public.expediente));
$$;

create function public.horarios_livres(p_dia date, p_servicos text[], p_profissional uuid default null)
returns table (inicio timestamptz)
language sql stable security definer set search_path = '' as $$
  select distinct l.inicio
  from public._livres(p_dia,
    (select coalesce(sum(minutos), 0)::int from public._resolver(p_servicos)), p_profissional) l
  order by 1;
$$;

create function public.agendar(
  p_servicos text[], p_inicio timestamptz, p_nome text,
  p_telefone text default null, p_profissional uuid default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_equipe  boolean := public.eh_equipe();
  v_nome    text := btrim(coalesce(p_nome, ''));
  v_tel     text := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
  v_dia     date := (p_inicio at time zone 'America/Sao_Paulo')::date;
  v_min     integer;
  v_total   integer;
  v_prof    uuid;
  v_id      uuid;
  v_codigo  uuid;
begin
  if length(v_nome) not between 2 and 60 then
    raise exception 'Escreva seu nome.';
  end if;
  if length(v_tel) in (12, 13) and left(v_tel, 2) = '55' then
    v_tel := substr(v_tel, 3);
  end if;
  if length(v_tel) not in (10, 11) and not (v_equipe and v_tel = '') then
    raise exception 'Escreva o telefone com DDD.';
  end if;

  if cardinality(p_servicos) is null or cardinality(p_servicos) = 0 or exists (
    select 1 from unnest(p_servicos) x(sid)
    where not exists (select 1 from public.servicos s where s.id = x.sid and s.ativo)
  ) then
    raise exception 'Escolha pelo menos um serviço da lista.';
  end if;
  select sum(minutos), sum(preco) into v_min, v_total from public._resolver(p_servicos);

  if not v_equipe then
    perform pg_advisory_xact_lock(hashtext(v_tel));
    if (select count(*) from public.agendamentos
        where telefone = v_tel and status = 'confirmado' and inicio > now()) >= 3 then
      raise exception 'Este telefone já tem 3 horários marcados. Fale com a barbearia pelo WhatsApp.';
    end if;
  end if;

  -- "Tanto faz": começa por quem tem menos clientes no dia.
  for v_prof in
    select l.profissional_id
    from public._livres(v_dia, v_min, p_profissional) l
    join public.profissionais p on p.id = l.profissional_id
    where l.inicio = p_inicio
    order by (select count(*) from public.agendamentos a
              where a.profissional_id = p.id and a.status = 'confirmado'
                and (a.inicio at time zone 'America/Sao_Paulo')::date = v_dia), p.ordem
  loop
    begin
      insert into public.agendamentos (profissional_id, nome, telefone, inicio, fim, total)
      values (v_prof, v_nome, nullif(v_tel, ''), p_inicio, p_inicio + make_interval(mins => v_min), v_total)
      returning id, codigo into v_id, v_codigo;

      insert into public.agendamento_itens (agendamento_id, servico_id, nome, preco, minutos)
      select v_id, r.id, r.nome, r.preco, r.minutos from public._resolver(p_servicos) r;

      return public.ver_agendamento(v_codigo);
    exception when exclusion_violation then
      null; -- outra pessoa pegou agora mesmo; tenta o próximo profissional
    end;
  end loop;

  raise exception 'Esse horário não está mais livre. Escolha outro.';
end $$;

create function public.ver_agendamento(p_codigo uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'codigo', a.codigo, 'nome', a.nome, 'profissional', p.nome,
    'inicio', a.inicio, 'fim', a.fim, 'total', a.total, 'status', a.status,
    'itens', (select jsonb_agg(jsonb_build_object('nome', i.nome, 'preco', i.preco) order by i.preco desc)
              from public.agendamento_itens i where i.agendamento_id = a.id))
  from public.agendamentos a join public.profissionais p on p.id = a.profissional_id
  where a.codigo = p_codigo;
$$;

create function public.cancelar_agendamento(p_codigo uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.agendamentos set status = 'cancelado'
  where codigo = p_codigo and status = 'confirmado' and inicio > now();
  if not found then
    raise exception 'Este horário não pode mais ser cancelado por aqui.';
  end if;
  return public.ver_agendamento(p_codigo);
end $$;

/* ---------- funções do painel (só equipe) ---------- */

create function public.painel_dia(p_dia date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_de  timestamptz := p_dia::timestamp at time zone 'America/Sao_Paulo';
  v_ate timestamptz := (p_dia + 1)::timestamp at time zone 'America/Sao_Paulo';
begin
  perform public._exigir_equipe();
  return jsonb_build_object(
    'agendamentos', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id, 'profissional_id', a.profissional_id, 'nome', a.nome, 'telefone', a.telefone,
        'inicio', a.inicio, 'fim', a.fim, 'total', a.total, 'status', a.status,
        'servicos', (select string_agg(i.nome, ', ' order by i.preco desc)
                     from public.agendamento_itens i where i.agendamento_id = a.id))
        order by a.inicio), '[]')
      from public.agendamentos a where a.inicio >= v_de and a.inicio < v_ate),
    'bloqueios', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', b.id, 'profissional_id', b.profissional_id, 'inicio', b.inicio, 'fim', b.fim,
        'motivo', b.motivo) order by b.inicio), '[]')
      from public.bloqueios b where b.inicio < v_ate and b.fim > v_de));
end $$;

create function public.painel_status(p_id uuid, p_status text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  update public.agendamentos set status = p_status where id = p_id;
exception when exclusion_violation then
  raise exception 'Já existe outro cliente nesse horário.';
end $$;

-- Sem p_de e p_ate, bloqueia o dia inteiro. Devolve quantos clientes já estavam marcados.
create function public.painel_bloquear(
  p_dia date, p_de time default null, p_ate time default null,
  p_profissional uuid default null, p_motivo text default ''
) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_de  timestamptz := (p_dia + coalesce(p_de, time '00:00')) at time zone 'America/Sao_Paulo';
  v_ate timestamptz := (case when p_ate is null then (p_dia + 1)::timestamp else p_dia + p_ate end)
                       at time zone 'America/Sao_Paulo';
begin
  perform public._exigir_equipe();
  if v_ate <= v_de then
    raise exception 'O fim precisa ser depois do começo.';
  end if;
  insert into public.bloqueios (profissional_id, inicio, fim, motivo)
  values (p_profissional, v_de, v_ate, left(btrim(coalesce(p_motivo, '')), 80));
  return (select count(*) from public.agendamentos a
    where a.status = 'confirmado' and a.inicio < v_ate and a.fim > v_de
      and (p_profissional is null or a.profissional_id = p_profissional));
end $$;

create function public.painel_desbloquear(p_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  delete from public.bloqueios where id = p_id;
end $$;

create function public.painel_servicos() returns setof public.servicos
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  return query select * from public.servicos order by ordem;
end $$;

create function public.painel_salvar_servico(p_id text, p_preco integer, p_minutos integer, p_ativo boolean)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  update public.servicos set preco = p_preco, minutos = p_minutos, ativo = p_ativo where id = p_id;
end $$;

create function public.painel_salvar_expediente(p_dia integer, p_abre time default null, p_fecha time default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  if (p_abre is null) <> (p_fecha is null) or p_abre >= p_fecha then
    raise exception 'Confira os horários de abrir e fechar.';
  end if;
  update public.expediente set abre = p_abre, fecha = p_fecha where dia = p_dia;
end $$;

/* ---------- permissões ---------- */

revoke execute on all functions in schema public from public, anon, authenticated;

grant usage on schema public to anon, authenticated;
grant execute on function
  public.site_dados(),
  public.horarios_livres(date, text[], uuid),
  public.agendar(text[], timestamptz, text, text, uuid),
  public.ver_agendamento(uuid),
  public.cancelar_agendamento(uuid)
to anon, authenticated;
grant execute on function
  public.eh_equipe(),
  public.painel_dia(date),
  public.painel_status(uuid, text),
  public.painel_bloquear(date, time, time, uuid, text),
  public.painel_desbloquear(uuid),
  public.painel_servicos(),
  public.painel_salvar_servico(text, integer, integer, boolean),
  public.painel_salvar_expediente(integer, time, time)
to authenticated;

/* ---------- dados iniciais (do AppBarber) ---------- */

insert into public.servicos (id, grupo, nome, preco, minutos, partes, ordem) values
  ('corte',       'Cabelo e barba',   'Corte de cabelo',                   4000, 45, null, 1),
  ('barba',       'Cabelo e barba',   'Barba',                             3000, 30, null, 2),
  ('bigode',      'Cabelo e barba',   'Bigode',                            1000, 15, null, 3),
  ('pezinho',     'Cabelo e barba',   'Pezinho',                           1000, 15, null, 4),
  ('relaxamento', 'Cabelo e barba',   'Relaxamento (alisamento americano)', 3000, 15, null, 5),
  ('cb',          'Combos',           'Cabelo + barba',                    6500, 75, '{corte,barba}', 6),
  ('cbs',         'Combos',           'Cabelo + barba + sobrancelha',      7000, 75, '{corte,barba,sobrancelha}', 7),
  ('cs',          'Combos',           'Cabelo + sobrancelha',              4500, 60, '{corte,sobrancelha}', 8),
  ('sobrancelha', 'Rosto e cuidados', 'Sobrancelha',                        500, 15, null, 9),
  ('nariz',       'Rosto e cuidados', 'Depilação de nariz',                1500, 15, null, 10),
  ('hidratacao',  'Rosto e cuidados', 'Hidratação',                        1500, 15, null, 11),
  ('pele',        'Rosto e cuidados', 'Limpeza de pele simples',           1500, 15, null, 12),
  ('pelepremium', 'Rosto e cuidados', 'Limpeza de pele premium',           3500, 45, null, 13);

insert into public.produtos (nome, preco, ordem) values
  ('Pomada caramelo', 3500, 1),
  ('Pomada efeito seco', 3500, 2),
  ('Pomada matte', 5500, 3),
  ('Shampoo Arsenal da Barba', 4000, 4);

insert into public.profissionais (nome, ordem) values ('Eduardo', 1), ('Felipinho', 2);

insert into public.expediente (dia, abre, fecha) values
  (0, null, null),
  (1, '13:00', '20:00'),
  (2, '08:30', '20:00'),
  (3, '08:30', '20:00'),
  (4, '08:30', '20:00'),
  (5, '08:30', '20:00'),
  (6, '08:30', '20:00');
