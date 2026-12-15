-- Testes de isolamento (dados fictícios). Qualquer falha interrompe com erro.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','a@exemplo.com'),('00000000-0000-0000-0000-00000000000b','b@exemplo.com');
insert into public.lancamentos (user_id,data,competencia,fonte,descricao,valor_centavos,tipo,origem,chave) values
 ('00000000-0000-0000-0000-00000000000a','2027-01-05','2027-01','manual','Café fictício',1200,'despesa','teste','a1'),
 ('00000000-0000-0000-0000-00000000000b','2027-01-05','2027-01','manual','Outra pessoa',9900,'despesa','teste','b1');
insert into public.metas (id,user_id,nome,alvo_centavos) values ('10000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000b','Meta da B',100000);

-- 1) anônimo não vê nada e nem consegue consultar
set role anon;
do $$ begin perform count(*) from public.lancamentos; raise exception 'FALHA: anônimo conseguiu consultar'; exception when insufficient_privilege then raise notice 'ok 1: anônimo sem acesso'; end $$;
reset role;

-- 2) A logada SEM 2 fatores (aal1) não vê nada
set role authenticated; select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal1"}',false);
do $$ begin if (select count(*) from public.lancamentos) <> 0 then raise exception 'FALHA: aal1 viu dados'; end if; raise notice 'ok 2: sem 2FA não vê nada'; end $$;

-- 3) A com 2 fatores vê só os dela
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal2"}',false);
do $$ begin if (select count(*) from public.lancamentos) <> 1 or exists (select 1 from public.lancamentos where descricao='Outra pessoa') then raise exception 'FALHA: A viu dados de B'; end if; raise notice 'ok 3: vê só os próprios'; end $$;

-- 4) A não consegue gravar em nome de B
do $$ begin
  insert into public.lancamentos (user_id,data,competencia,fonte,descricao,valor_centavos,tipo,origem,chave) values ('00000000-0000-0000-0000-00000000000b','2027-01-06','2027-01','manual','invasão',1,'despesa','teste','x');
  raise exception 'FALHA: gravou em nome de outra';
exception when insufficient_privilege then raise notice 'ok 4: não grava para outra pessoa'; end $$;

-- 5) A não altera nem apaga dados de B (afeta 0 linhas)
do $$ declare n int; begin
  update public.lancamentos set valor_centavos = 0 where chave = 'b1'; get diagnostics n = row_count; if n <> 0 then raise exception 'FALHA: alterou de B'; end if;
  delete from public.lancamentos where chave = 'b1'; get diagnostics n = row_count; if n <> 0 then raise exception 'FALHA: apagou de B'; end if;
  raise notice 'ok 5: não altera nem apaga de outra pessoa'; end $$;

-- 6) A não consegue pendurar movimento na meta de B
do $$ begin
  insert into public.movimentos_meta (meta_id,data,valor_centavos) values ('10000000-0000-0000-0000-00000000000b','2027-01-06',100);
  raise exception 'FALHA: usou meta de outra';
exception when raise_exception then if sqlerrm like 'FALHA%' then raise; end if; raise notice 'ok 6: meta de outra pessoa recusada';
  when insufficient_privilege then raise notice 'ok 6: meta de outra pessoa recusada'; end $$;

-- 7) gravação normal funciona e user_id é preenchido sozinho
insert into public.lancamentos (data,competencia,fonte,descricao,valor_centavos,tipo,origem,chave) values ('2027-01-07','2027-01','manual','Restaurante fictício',30000,'despesa','Cerejinha','a2');
do $$ begin if (select count(*) from public.lancamentos) <> 2 then raise exception 'FALHA: inserção própria'; end if; raise notice 'ok 7: grava os próprios dados'; end $$;

-- 8) mesma chave não entra duas vezes (extrato reenviado)
do $$ begin
  insert into public.lancamentos (data,competencia,fonte,descricao,valor_centavos,tipo,origem,chave) values ('2027-01-07','2027-01','manual','Restaurante fictício',30000,'despesa','Cerejinha','a2');
  raise exception 'FALHA: duplicou';
exception when unique_violation then raise notice 'ok 8: duplicado recusado'; end $$;
reset role;
\echo TODOS OS TESTES DE PRIVACIDADE PASSARAM
