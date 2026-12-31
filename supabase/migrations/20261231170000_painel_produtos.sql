-- Painel: adicionar e remover serviços, e cuidar dos produtos.

-- Cada agendamento já guarda o nome e o preço do serviço, então o serviço
-- pode ser apagado sem mexer em quem já marcou.
alter table public.agendamento_itens drop constraint agendamento_itens_servico_id_fkey;

create function public._conferir_item(p_nome text, p_preco integer) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v_nome text := btrim(coalesce(p_nome, ''));
begin
  if length(v_nome) not between 2 and 60 then
    raise exception 'Escreva um nome com 2 a 60 letras.';
  end if;
  if p_preco is null or p_preco < 0 then
    raise exception 'Confira o preço.';
  end if;
  return v_nome;
end $$;

create function public.painel_criar_servico(p_grupo text, p_nome text, p_preco integer, p_minutos integer)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_nome text;
  v_novo public.servicos;
begin
  perform public._exigir_equipe();
  v_nome := public._conferir_item(p_nome, p_preco);
  if p_minutos is null or p_minutos not between 5 and 480 then
    raise exception 'A duração precisa ser de 5 a 480 minutos.';
  end if;
  if length(btrim(coalesce(p_grupo, ''))) not between 2 and 40 then
    raise exception 'Escolha o grupo do serviço.';
  end if;
  if exists (select 1 from public.servicos where lower(nome) = lower(v_nome)) then
    raise exception 'Já existe um serviço com esse nome.';
  end if;
  insert into public.servicos (id, grupo, nome, preco, minutos, ordem)
  values (gen_random_uuid()::text, btrim(p_grupo), v_nome, p_preco, p_minutos,
    (select coalesce(max(ordem), 0) + 1 from public.servicos))
  returning * into v_novo;
  return to_jsonb(v_novo);
end $$;

create function public.painel_remover_servico(p_id text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_combos text;
begin
  perform public._exigir_equipe();
  select string_agg(nome, ', ' order by ordem) into v_combos from public.servicos where p_id = any(partes);
  if v_combos is not null then
    raise exception 'Este serviço faz parte de: %. Remova primeiro o combo, ou só deixe o serviço oculto.', v_combos;
  end if;
  delete from public.servicos where id = p_id;
end $$;

create function public.painel_produtos() returns setof public.produtos
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  return query select * from public.produtos order by ordem, id;
end $$;

create function public.painel_criar_produto(p_nome text, p_preco integer) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_nome text;
  v_novo public.produtos;
begin
  perform public._exigir_equipe();
  v_nome := public._conferir_item(p_nome, p_preco);
  if exists (select 1 from public.produtos where lower(nome) = lower(v_nome)) then
    raise exception 'Já existe um produto com esse nome.';
  end if;
  insert into public.produtos (nome, preco, ordem)
  values (v_nome, p_preco, (select coalesce(max(ordem), 0) + 1 from public.produtos))
  returning * into v_novo;
  return to_jsonb(v_novo);
end $$;

create function public.painel_salvar_produto(p_id bigint, p_preco integer, p_ativo boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  if p_preco is null or p_preco < 0 then
    raise exception 'Confira o preço.';
  end if;
  update public.produtos set preco = p_preco, ativo = p_ativo where id = p_id;
end $$;

create function public.painel_remover_produto(p_id bigint) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  delete from public.produtos where id = p_id;
end $$;

revoke execute on function
  public._conferir_item(text, integer),
  public.painel_criar_servico(text, text, integer, integer),
  public.painel_remover_servico(text),
  public.painel_produtos(),
  public.painel_criar_produto(text, integer),
  public.painel_salvar_produto(bigint, integer, boolean),
  public.painel_remover_produto(bigint)
from public, anon, authenticated;
grant execute on function
  public.painel_criar_servico(text, text, integer, integer),
  public.painel_remover_servico(text),
  public.painel_produtos(),
  public.painel_criar_produto(text, integer),
  public.painel_salvar_produto(bigint, integer, boolean),
  public.painel_remover_produto(bigint)
to authenticated;
