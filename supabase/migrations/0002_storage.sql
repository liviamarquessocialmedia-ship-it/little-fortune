-- Arquivos privados (extratos, faturas e a imagem da mascote): pasta = id da usuária
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('privado', 'privado', false, 10485760, array['application/pdf','text/csv','text/plain','application/x-ofx','application/octet-stream','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false;

create policy "privado: só a dona, com 2 fatores" on storage.objects for all to authenticated
  using (bucket_id = 'privado' and (storage.foldername(name))[1] = (select public.eu())::text)
  with check (bucket_id = 'privado' and (storage.foldername(name))[1] = (select public.eu())::text);
