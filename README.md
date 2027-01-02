# Barbearia Alcapone: site e agenda

React + Vite + TypeScript no site, Supabase no banco. Visual com Tailwind e shadcn/ui: os componentes ficam em
`src/components/ui`, as cores em `src/index.css`. Para trazer outro componente: `npx shadcn@latest add <nome>`.

| Endereço | O que é |
| --- | --- |
| `/` | Site e agendamento |
| `/horario/<código>` | Página do cliente para ver ou cancelar |
| `/meus-horarios` | Horários do cliente, depois do código por e-mail |
| `/painel` | Agenda da equipe, folgas, preços e expediente (com login) |

## Comandos

```
npm run teste    # site com banco de mentira, não toca no Supabase
npm run dev      # site ligado ao Supabase do .env.local (dados de verdade)
npm test         # testa as regras da agenda
npm run build    # gera a pasta dist para publicar
npm run demo     # gera a pasta dist-demo, a versão de apresentação (GitHub Pages)
```

O acesso ao painel de teste e o código que valida qualquer e-mail de teste estão em `.env.teste`.

## Banco (Supabase CLI)

```
npx supabase login
npx supabase link --project-ref <ref do projeto>
npx supabase db push --remote --dry-run
npx supabase db push --remote
```

Depois de enviada, uma migração não deve ser editada. Para mudar o banco, crie outra com
`npx supabase migration new <nome>`.

### Dar acesso ao painel

1. No painel do Supabase, em Authentication > Users > Add user, crie a conta com e-mail e senha
   (deixe "Auto Confirm User" marcado).
2. No painel do site, entre como dono, abra Equipe > Adicionar, escreva o e-mail e escolha o nível.

Só o primeiro dono precisa ser posto direto no banco:
`npx supabase db query --remote "insert into public.equipe (user_id, nivel) select id, 3 from auth.users where email = 'EMAIL'"`

| Nível | Pode |
| --- | --- |
| 1 Funcionário | Agenda, folgas e registrar vendas |
| 2 Gerente | O de cima, mais desconto, editar e apagar vendas, estoque e balanço |
| 3 Dono | Tudo, inclusive preços, produtos, funcionamento e equipe |

Quem confere é o banco (`_exigir_nivel`); a tela só esconde o que a pessoa não pode usar.

## E-mail dos clientes (Resend)

O cliente confirma o e-mail com um código antes de marcar. O Supabase Auth cria o código e o Resend entrega.
Faça nesta ordem, antes de enviar a migração `20261231180000_clientes.sql`:

1. Registre o domínio (.com.br: registro.br).
2. No Resend, em Domains, adicione o domínio e copie os registros DNS que ele mostrar para o lugar onde o
   domínio foi registrado. Espere aparecer "Verified".
3. No Resend, em API Keys, crie uma chave só com permissão de envio (Sending access).
4. No Supabase, em Authentication > Email > SMTP Settings, ligue o SMTP próprio: host `smtp.resend.com`,
   porta `465`, usuário `resend`, senha = a chave do Resend, remetente `agenda@SEU-DOMINIO`,
   nome `Barbearia Alcapone`. A chave fica só ali: nunca no site, no código ou em conversa.
5. Nos modelos de e-mail do Supabase, em "Confirm sign up" e em "Magic link or OTP", use o assunto
   `Seu código da Barbearia Alcapone` e cole o conteúdo de `supabase/templates/codigo.html` nos dois.
6. No provedor de e-mail do Supabase, deixe a confirmação de e-mail ligada e o código com 6 números.
7. Envie a migração (`db push`) e marque um horário de teste.

Limites: o Supabase começa com 30 e-mails por hora (dá para aumentar em Rate Limits). O Resend grátis envia
100 por dia e 3.000 por mês.

## Publicar

Na hospedagem, configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`, com
`npm run build` como comando e `dist` como pasta. Nunca use a chave secret ou service_role no site.

## Demonstração

`npm run demo` gera uma versão que roda inteira no navegador de quem abre: o mesmo banco e as mesmas regras,
com clientes inventados e sem ligação com o Supabase. Ela é publicada no GitHub Pages em `/barbearia-alcapone/`
(se o repositório mudar de nome, mude `base` em `vite.config.js`). O código é em `src/demo`.

## App Android

As tabelas são fechadas. O app deve chamar as mesmas funções que o site, com a mesma URL e chave pública:

- Sem login: `site_dados`, `produtos_fotos`, `horarios_livres`, `ver_agendamento`, `cancelar_agendamento`
- Cliente com e-mail validado (`signInWithOtp` e `verifyOtp`): `agendar`, `meus_horarios`
- Equipe (após login, conforme o nível): `eh_equipe`, `meu_nivel`, `painel_equipe`,
  `painel_salvar_acesso`, `painel_remover_acesso`, `painel_editar_venda`, `painel_dia`, `painel_concluir`, `painel_esquecidos`, `painel_status`, `painel_bloquear`,
  `painel_desbloquear`, `painel_servicos`, `painel_salvar_servico`, `painel_criar_servico`,
  `painel_remover_servico`, `painel_produtos`, `painel_criar_produto`, `painel_salvar_produto`,
  `painel_remover_produto`, `painel_foto_produto`, `painel_estoque`, `painel_mover_estoque`,
  `painel_vendas`, `painel_registrar`, `painel_remover_venda`, `painel_balanco`, `painel_salvar_expediente`

Os parâmetros estão em `src/api.ts`. Preços em centavos.

## Lembrete no WhatsApp

Horário marcado pelo cliente no site recebe um lembrete 1 hora antes, pela API oficial da Meta.
O banco confere de minuto em minuto (`_lembrar`). Quem marca com menos de 1 hora não recebe.

1. Em developers.facebook.com, crie um app de WhatsApp e anote o "Phone number ID" e o token.
2. No WhatsApp Manager, crie o modelo `lembrete_horario` (Utilidade, Português do Brasil) com três variáveis:
   `Olá, {{1}}! Lembrete da Barbearia Alcapone: seu horário é hoje às {{2}}, com {{3}}. Se não puder vir, avise a barbearia.`
3. No Supabase, em Integrations > Vault, crie os segredos `whatsapp_token`, `whatsapp_numero_id` e
   `whatsapp_para` (um telefone com DDD para testar, ou `todos` para valer).
4. Teste: `npx supabase db query --remote "select public._testar_lembrete()"`

Para desligar, apague `whatsapp_para`. O painel mostra em cada horário se o lembrete saiu.

## Pix antecipado

Opcional para o cliente: o horário fica marcado sem pagar. Em Ajustes > Pix, o dono liga a oferta.
O banco já aceita um desconto para quem paga antes (`pix_config.desconto`), mas ele fica em 0 e sem campo na tela. Cancelou, o valor aparece na Agenda para o gerente ou o dono devolver.

Nos testes e na demonstração o pagamento é simulado (`pixSimulado`). Para receber de verdade ainda falta a
Edge Function `pix`, que cria a cobrança no provedor e recebe o aviso de pagamento, chamando
`_pix_abrir`, `_pix_guardar` e `_pix_pago`. Não ligue a oferta no site real antes disso.
