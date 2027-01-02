-- Cliente valida o e-mail com um código antes de marcar e vê os próprios horários.
-- O código é do Supabase Auth; o Resend só entrega o e-mail.

alter table public.agendamentos
  add column cliente_id uuid references auth.users(id) on delete set null;  -- null = marcado pela equipe
create index on public.agendamentos (cliente_id, inicio);

create or replace function public.agendar(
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
  v_cliente uuid;
begin
  if not v_equipe then
    select id into v_cliente from auth.users
    where id = auth.uid() and email is not null and email_confirmed_at is not null;
    if v_cliente is null then
      raise exception 'Confirme seu e-mail para marcar.';
    end if;
  end if;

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
    perform pg_advisory_xact_lock(hashtext(v_cliente::text));
    if (select count(*) from public.agendamentos
        where (telefone = v_tel or cliente_id = v_cliente) and status = 'confirmado' and inicio > now()) >= 3 then
      raise exception 'Você já tem 3 horários marcados. Fale com a barbearia pelo WhatsApp.';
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
      insert into public.agendamentos (profissional_id, tanto_faz, pelo_site, cliente_id, nome, telefone, inicio, fim, total)
      values (v_prof, p_profissional is null, not v_equipe, v_cliente, v_nome, nullif(v_tel, ''), p_inicio, p_inicio + make_interval(mins => v_min), v_total)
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

-- Os horários da pessoa logada, do mais novo para o mais antigo.
create function public.meus_horarios() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.ver_agendamento(m.codigo) order by m.inicio desc), '[]')
  from (select a.codigo, a.inicio from public.agendamentos a
        where a.cliente_id = auth.uid() order by a.inicio desc limit 30) m;
$$;

revoke execute on function public.agendar(text[], timestamptz, text, text, uuid) from anon;
revoke execute on function public.meus_horarios() from public, anon, authenticated;
grant execute on function public.meus_horarios() to authenticated;
