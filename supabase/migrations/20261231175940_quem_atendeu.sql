-- Ninguém conclui um atendimento sem dizer quem atendeu, e o painel lembra dos esquecidos.
-- profissional_id continua sendo a reserva na agenda; atendido_por é quem fez de verdade.

alter table public.agendamentos add column tanto_faz boolean not null default false; -- o cliente não escolheu; o sistema separou alguém
alter table public.agendamentos add column atendido_por uuid references public.profissionais on delete set null;

-- Conclui, ou corrige quem atendeu (corrigir é para gerente ou dono).
create function public.painel_concluir(p_id uuid, p_profissional uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v public.agendamentos;
begin
  perform public._exigir_equipe();
  if p_profissional is null or not exists (select 1 from public.profissionais where id = p_profissional) then
    raise exception 'Diga quem atendeu.';
  end if;
  select * into v from public.agendamentos where id = p_id for update;
  if not found then
    raise exception 'Este horário não existe mais.';
  end if;
  if v.status = 'concluido' and v.atendido_por is distinct from p_profissional then
    perform public._exigir_nivel(2);
  end if;
  update public.agendamentos set status = 'concluido', atendido_por = p_profissional where id = p_id;
exception when exclusion_violation then
  raise exception 'Já existe outro cliente nesse horário.';
end $$;

create or replace function public.painel_status(p_id uuid, p_status text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  if p_status = 'concluido' then
    raise exception 'Diga quem atendeu.'; -- só por painel_concluir
  end if;
  if exists (select 1 from public.agendamentos where id = p_id and status = 'concluido' for update) then
    perform public._exigir_nivel(2);
  end if;
  update public.agendamentos set status = p_status, atendido_por = null where id = p_id;
exception when exclusion_violation then
  raise exception 'Já existe outro cliente nesse horário.';
end $$;

-- Horários que já acabaram e ninguém disse se foram atendidos, dos últimos 60 dias.
create function public.painel_esquecidos() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'profissional_id', a.profissional_id, 'tanto_faz', a.tanto_faz, 'nome', a.nome, 'inicio', a.inicio, 'total', a.total,
      'servicos', (select string_agg(i.nome, ', ' order by i.preco desc) from public.agendamento_itens i where i.agendamento_id = a.id))
      order by a.inicio), '[]')
    from public.agendamentos a
    where a.status = 'confirmado' and a.fim < now() and a.inicio > now() - interval '60 days');
end $$;

-- Pequenas trocas em funções que já existem. Se o texto esperado não estiver lá, para tudo.
do $troca$
declare
  v record;
  v_def text;
begin
  for v in select * from (values
    ('public.agendar(text[],timestamptz,text,text,uuid)', 'insert into public.agendamentos (profissional_id, ', 'insert into public.agendamentos (profissional_id, tanto_faz, '),
    ('public.agendar(text[],timestamptz,text,text,uuid)', 'values (v_prof, ', 'values (v_prof, p_profissional is null, '),
    ('public.painel_dia(date)', '''status'', a.status,', '''status'', a.status, ''tanto_faz'', a.tanto_faz, ''atendido_por'', a.atendido_por,'),
    ('public.painel_vendas(date)', 'select null, a.profissional_id, ''servico''', 'select null, coalesce(a.atendido_por, a.profissional_id), ''servico'''),
    ('public.painel_balanco(date,date)', '::date, a.profissional_id, ''servico''', '::date, coalesce(a.atendido_por, a.profissional_id), ''servico''')
  ) as t(funcao, de, para) loop
    v_def := pg_get_functiondef(v.funcao::regprocedure);
    if (length(v_def) - length(replace(v_def, v.de, ''))) <> length(v.de) then
      raise exception 'Não deu para ajustar %', v.funcao;
    end if;
    execute replace(v_def, v.de, v.para);
  end loop;
end $troca$;

revoke execute on function public.painel_concluir(uuid, uuid), public.painel_esquecidos() from public, anon, authenticated;
grant execute on function public.painel_concluir(uuid, uuid), public.painel_esquecidos() to authenticated;
