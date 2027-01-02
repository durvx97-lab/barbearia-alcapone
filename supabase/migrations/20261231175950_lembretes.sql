-- Lembrete no WhatsApp 1 hora antes, para horários marcados pelo cliente no site.
-- De minuto em minuto o próprio banco procura quem avisar e chama a API oficial da Meta.
--
-- As chaves ficam no Vault do Supabase (nunca aqui nem no site). Sem as três primeiras, nada é enviado:
--   whatsapp_token      token da Meta
--   whatsapp_numero_id  identificação do número que envia
--   whatsapp_para       um telefone com DDD (fase de teste: só ele recebe) ou a palavra todos
--   whatsapp_modelo     opcional; nome da mensagem aprovada (padrão: lembrete_horario)

alter table public.agendamentos add column pelo_site boolean not null default false;

create table public.lembretes (
  agendamento_id  uuid primary key references public.agendamentos(id) on delete cascade, -- no máximo um por horário
  pedido          bigint not null,
  estado          text not null default 'enviando' check (estado in ('enviando', 'enviado', 'falhou')),
  erro            text,
  tentativas      integer not null default 1,
  quando          timestamptz not null default now()
);
create index on public.lembretes (estado) where estado = 'enviando';
alter table public.lembretes enable row level security;
revoke all on public.lembretes from anon, authenticated;

create function public._segredo(p_nome text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select nullif(btrim(decrypted_secret), '') from vault.decrypted_secrets where name = p_nome);
end $$;

-- Devolve o número do pedido; a resposta da Meta chega depois em net._http_response.
create function public._enviar_lembrete(p_telefone text, p_nome text, p_hora text, p_profissional text) returns bigint
language plpgsql volatile security definer set search_path = '' as $$
begin
  return net.http_post(
    url := 'https://graph.facebook.com/v27.0/' || public._segredo('whatsapp_numero_id') || '/messages',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || public._segredo('whatsapp_token')),
    body := jsonb_build_object(
      'messaging_product', 'whatsapp', 'recipient_type', 'individual', 'to', '55' || p_telefone, 'type', 'template',
      'template', jsonb_build_object(
        'name', coalesce(public._segredo('whatsapp_modelo'), 'lembrete_horario'),
        'language', jsonb_build_object('code', 'pt_BR'),
        'components', jsonb_build_array(jsonb_build_object('type', 'body', 'parameters', jsonb_build_array(
          jsonb_build_object('type', 'text', 'text', p_nome),
          jsonb_build_object('type', 'text', 'text', p_hora),
          jsonb_build_object('type', 'text', 'text', p_profissional)))))),
    timeout_milliseconds := 10000);
end $$;

create function public._lembrar() returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_para text := public._segredo('whatsapp_para');
  v record;
begin
  -- Respostas dos pedidos anteriores.
  update public.lembretes l set
    estado = case when r.status_code between 200 and 299 then 'enviado' else 'falhou' end,
    erro = case when r.status_code between 200 and 299 then null
      else left(coalesce(r.status_code || ': ' || r.content, r.error_msg, 'Sem resposta da Meta.'), 500) end
  from net._http_response r where r.id = l.pedido and l.estado = 'enviando';
  update public.lembretes set estado = 'falhou', erro = 'Sem resposta da Meta.'
  where estado = 'enviando' and quando < now() - interval '5 minutes';

  if v_para is null or public._segredo('whatsapp_token') is null or public._segredo('whatsapp_numero_id') is null then
    return;
  end if;
  if lower(v_para) <> 'todos' then
    v_para := regexp_replace(v_para, '\D', '', 'g');
  end if;

  for v in
    select a.id, a.telefone, split_part(regexp_replace(a.nome, '\s+', ' ', 'g'), ' ', 1) as nome,
      to_char(a.inicio at time zone 'America/Sao_Paulo', 'HH24:MI') as hora, p.nome as profissional
    from public.agendamentos a
    join public.profissionais p on p.id = a.profissional_id
    left join public.lembretes l on l.agendamento_id = a.id
    where a.pelo_site and a.status = 'confirmado' and a.telefone is not null
      and a.inicio > now() + interval '5 minutes' and a.inicio <= now() + interval '1 hour'
      and a.criado_em <= a.inicio - interval '1 hour' -- marcou em cima da hora: acabou de ver o horário
      and (lower(v_para) = 'todos' or a.telefone = v_para)
      -- De novo só se a Meta disse que não aceitou agora (cheia ou fora do ar); sem resposta, não repete.
      and (l.agendamento_id is null or (l.estado = 'falhou' and l.tentativas < 3 and l.erro ~ '^(429|5\d\d):'))
    order by a.inicio
  loop
    insert into public.lembretes (agendamento_id, pedido)
    values (v.id, public._enviar_lembrete(v.telefone, v.nome, v.hora, v.profissional))
    on conflict (agendamento_id) do update
      set pedido = excluded.pedido, estado = 'enviando', erro = null, tentativas = public.lembretes.tentativas + 1, quando = now();
  end loop;
end $$;

-- Manda um exemplo agora, só para o telefone de teste. Rodar pelo SQL do Supabase.
create function public._testar_lembrete() returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_para text := regexp_replace(coalesce(public._segredo('whatsapp_para'), ''), '\D', '', 'g');
begin
  if length(v_para) not in (10, 11) then
    raise exception 'Ponha um telefone com DDD em whatsapp_para.';
  end if;
  return public._enviar_lembrete(v_para, 'Teste', to_char(now() at time zone 'America/Sao_Paulo' + interval '1 hour', 'HH24:MI'), 'Eduardo');
end $$;

revoke execute on function public._segredo(text), public._enviar_lembrete(text, text, text, text),
  public._lembrar(), public._testar_lembrete() from public, anon, authenticated;

-- Trocas em funções que já existem. Se o texto esperado não estiver lá, para tudo.
do $troca$
declare
  v record;
  v_def text;
begin
  for v in select * from (values
    ('public.agendar(text[],timestamptz,text,text,uuid)', '(profissional_id, tanto_faz, ', '(profissional_id, tanto_faz, pelo_site, '),
    ('public.agendar(text[],timestamptz,text,text,uuid)', 'values (v_prof, p_profissional is null, ', 'values (v_prof, p_profissional is null, not v_equipe, '),
    ('public.painel_dia(date)', '''tanto_faz'', a.tanto_faz,', '''tanto_faz'', a.tanto_faz,
        ''lembrete'', (select l.estado from public.lembretes l where l.agendamento_id = a.id),
        ''lembrete_erro'', (select l.erro from public.lembretes l where l.agendamento_id = a.id),')
  ) as t(funcao, de, para) loop
    v_def := pg_get_functiondef(v.funcao::regprocedure);
    if (length(v_def) - length(replace(v_def, v.de, ''))) <> length(v.de) then
      raise exception 'Não deu para ajustar %', v.funcao;
    end if;
    execute replace(v_def, v.de, v.para);
  end loop;
end $troca$;

-- O relógio só existe no Supabase; nos testes e na demonstração esta parte não roda.
do $relogio$
begin
  if (select count(*) from pg_available_extensions where name in ('pg_cron', 'pg_net')) = 2 then
    create extension if not exists pg_net with schema extensions;
    create extension if not exists pg_cron;
    perform cron.schedule('lembretes-whatsapp', '* * * * *', 'select public._lembrar()');
    perform cron.schedule('limpar-historico', '20 6 * * *', $limpa$delete from cron.job_run_details where end_time < now() - interval '3 days'$limpa$);
  end if;
end $relogio$;
