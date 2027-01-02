-- Foto opcional nos produtos. O painel reduz a imagem antes de enviar, então ela
-- cabe na própria tabela e funciona igual no site, no app e na demonstração.

alter table public.produtos add column imagem text
  check (length(imagem) <= 300000 and imagem ~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$');

-- Separada de site_dados para as fotos não atrasarem a agenda.
create function public.produtos_fotos() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(id, imagem), '{}') from public.produtos where ativo and imagem is not null;
$$;

-- Sem p_imagem, tira a foto.
create function public.painel_foto_produto(p_id bigint, p_imagem text default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public._exigir_equipe();
  update public.produtos set imagem = p_imagem where id = p_id;
exception when check_violation then
  raise exception 'Essa foto não serve. Use uma imagem JPG ou PNG.';
end $$;

revoke execute on function public.produtos_fotos(), public.painel_foto_produto(bigint, text) from public, anon, authenticated;
grant execute on function public.produtos_fotos() to anon, authenticated;
grant execute on function public.painel_foto_produto(bigint, text) to authenticated;
