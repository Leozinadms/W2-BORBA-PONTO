# W2 BORBA LOCADORA — Controle Operacional

Aplicação web estática para acompanhar operadores, obras e registros fotográficos. A interface pode ser hospedada na Hostinger; autenticação, banco, fotos privadas e atualizações em tempo real ficam no Supabase. O computador local não precisa permanecer ligado após a publicação.

## O que está implementado

- Login administrativo com Supabase Auth, recuperação de senha e verificação de vínculo em `administrators`.
- Dashboard com situação diária, contadores, gráficos Chart.js e atualização em tempo real.
- Cadastro e edição de operadores, horários, ativação, pesquisa e histórico.
- Cadastro e edição de obras, coordenadas, situação e disponibilidade.
- Formulário de operador sem e-mail/senha, com sessão anônima Supabase, nome de operador e obra digitados, seleção do tipo, foto obrigatória e autorização explícita de GPS.
- Nomes digitados não criam nem alteram cadastros oficiais; nomes sem correspondência são salvos no próprio registro e sinalizados para conferência administrativa.
- Upload de fotos para bucket privado; o registro só é confirmado depois de a foto e os dados passarem pela validação do servidor.
- Galeria com URLs assinadas temporárias, filtros, paginação, ampliação, download e mapa.
- Controle diário, relatórios com CSV/Excel e impressão para PDF pelo navegador.
- Banco com RLS, RPCs restritas, validações, registro de auditoria, limitação por sessão anônima e cadastro inicial de LEO/MRV.
- Edge Function opcional para aplicar retenção configurada, removendo fotos e registros expirados e deixando trilha de auditoria.

O nome digitado no formulário não comprova a identidade do operador. A autenticação individual por PIN está prevista como evolução, mas não está habilitada. Não existe integração de API com o Timemark: a foto é produzida externamente e anexada pelo operador. Os dados impressos na foto não são extraídos automaticamente. A localização do navegador e a foto não são consideradas autênticas sem verificação independente.

## 1. Executar no VS Code

1. Abra esta pasta no VS Code.
2. Configure o projeto Supabase conforme as próximas seções e preencha as credenciais públicas em `js/config.js`.
3. Para iniciar pelo VS Code, pressione **F5** e escolha a configuração **Abrir W2 Borba Locadora (servidor local)**. Ela inicia `serve.ps1` na porta `8080` e abre o site no Chrome. Se preferir Live Server, clique com o botão direito em `index.html` e escolha **Open with Live Server**; nesse caso, abra o endereço que a extensão mostrar.
4. Não abra os HTML diretamente com `file://`: módulos JavaScript, autenticação e geolocalização precisam de uma origem HTTP/HTTPS. Para produção, a localização exige HTTPS.
5. Teste o formulário de operador no celular, em HTTPS e com permissão de localização habilitada.

## 2. Criar e configurar o Supabase

1. Crie um projeto no [Supabase](https://supabase.com/). Guarde o projeto em uma organização administrada pela empresa e habilite MFA para contas administrativas.
2. No painel do Supabase, abra **SQL Editor**, crie uma consulta e execute todo o conteúdo de `banco.sql`.
3. O script cria as tabelas, índices, políticas RLS, funções RPC, bucket privado `operational-photos`, políticas de armazenamento, parâmetros iniciais e registros de exemplo LEO e MRV. Se uma versão anterior do `banco.sql` já foi executada, execute o arquivo atualizado novamente para preservar os registros e habilitar os nomes de operador e obra digitados.
4. Em **Authentication → Providers**, habilite o provedor **Anonymous Sign-Ins**. A área do operador depende dele. Não habilite leitura pública das tabelas nem torne o bucket público.
5. Em **Authentication → URL Configuration**, cadastre a URL pública do site como Site URL e inclua as URLs de login usadas para recuperação de senha. Durante o desenvolvimento, use a origem HTTP local apropriada.
6. Copie a **Project URL** e a chave **publishable** (ou a chave pública `anon` legada) em `js/config.js`:

   ```js
   export const SUPABASE_URL = "https://SEU_PROJETO.supabase.co";
   export const SUPABASE_ANON_KEY = "SUA_CHAVE_PUBLICA";
   ```

   Essas são credenciais públicas de cliente e ficam protegidas pelas políticas RLS. **Nunca** use `service_role`, `secret key` ou senha administrativa no frontend/repositório.
7. Em **Database → Replication**, confirme que `operational_records` está na publicação `supabase_realtime`. O SQL tenta adicioná-la automaticamente se a publicação já existir.
8. Verifique em **Storage** se `operational-photos` aparece como **private**, com limite de 10 MB e tipos de imagem permitidos.

## 3. Criar o primeiro administrador

1. Em **Authentication → Users**, crie o usuário com o e-mail preenchido em `login.html` e defina uma senha forte, ou convide o administrador pelo fluxo de autenticação permitido pela organização. O formulário pré-preenche somente o e-mail; a senha nunca deve ser gravada no código.
2. Copie o UUID desse usuário.
3. No SQL Editor, execute substituindo os valores:

   ```sql
   insert into public.administrators(user_id, display_name)
   values ('UUID_DO_USUARIO_AUTH', 'Nome do administrador');
   ```

4. Acesse `login.html` e entre com esse e-mail e senha. Uma conta válida no Auth sem uma linha correspondente em `administrators` não entra no painel.
5. Configure a política de senha, MFA e recuperação de conta conforme os controles da empresa.

## 4. Teste inicial com LEO e MRV

1. Entre no painel e confira LEO em **Operadores** e MRV em **Obras**. O seed só cria esses exemplos uma vez e não cria registros operacionais fictícios.
2. Para enviar um teste, abra `operador.html` em um navegador HTTPS, digite `LEO`, `MRV` e um tipo de registro, anexe uma foto de teste e autorize o GPS. Os nomes serão associados a cadastros já existentes quando houver correspondência; nomes desconhecidos não criam cadastros.
3. Aguarde a confirmação final do servidor. O registro aparecerá no painel e na galeria; a foto só será servida por URL assinada temporária a um administrador.
4. Não use imagens/dados de funcionários reais durante testes sem autorização e finalidade legítima.

## 5. Hospedar na Hostinger

1. Faça upload do conteúdo desta pasta para a raiz pública do domínio (`public_html`) pelo gerenciador de arquivos ou FTP seguro. Mantenha `css/`, `js/` e `assets/` na estrutura original.
2. Ative SSL/HTTPS no domínio e force HTTPS. A Geolocation API não funciona de forma confiável em HTTP de produção.
3. Atualize Site URL/Redirect URLs do Supabase para o domínio HTTPS.
4. Confirme se a CSP ou outras políticas da hospedagem permitem as CDNs utilizadas: Supabase JS, Chart.js, Leaflet, OpenStreetMap tiles e SheetJS.
5. Teste login, recuperação de senha, consulta de fotos, mapas, envio por celular, RLS e Realtime após a publicação.
6. Não envie arquivos `.env` com segredos. `js/config.js` contém somente URL e chave pública do cliente.

## 6. Operação

- Cadastre os demais operadores em **Operadores**. Cada perfil possui seus próprios horários, função, máquina/equipamento, telefone e status ativo.
- Cadastre as obras em **Obras**. O formulário aceita qualquer nome digitado; nomes que correspondem a obras ativas são vinculados, enquanto obras não cadastradas, inativas ou pausadas ficam no registro e sinalizadas para conferência, sem criar cadastro.
- Consulte o histórico por operador, acompanhamento diário, galeria, mapa e relatórios.
- Exporte CSV ou Excel; a opção **Imprimir / PDF** abre a impressão do navegador. Escolha “Salvar como PDF”.
- Configure a tolerância e os horários padrão em **Configurações**. Os horários individuais vigentes ficam no cadastro de cada operador.
- O horário de recebimento é o horário do servidor Supabase (`timestamptz`) e é exibido em `America/Cuiaba`. Não é o horário incorporado à imagem.
- Se um upload falhar após a foto ter sido armazenada, o formulário avisa para verificar com a administração antes de reenviar. Uploads sem conclusão expiram em 20 minutos; a administração pode limpar arquivos incompletos em Configurações.

## Privacidade, segurança e limites operacionais

- A localização é solicitada apenas no envio, com autorização explícita. A precisão informada é a reportada pelo navegador/dispositivo.
- Usuários anônimos não podem listar operadores, obras, registros ou fotos. A RPC de envio aceita somente o nome informado no formulário e uma foto autorizada para o próprio envio; o painel continua exclusivo para administradores.
- Fotos são privadas. A galeria usa URLs assinadas com validade limitada, acessíveis apenas após autorização administrativa.
- Registros operacionais não têm política de alteração/exclusão para o cliente. A auditoria registra as operações de cadastro, configurações e recebimento; credenciais e coordenadas não são copiadas para o log.
- A limitação de envios é por sessão anônima, além da prevenção de reenvio idêntico em curto intervalo. Como o nome digitado não identifica a pessoa e sessões anônimas podem ser recriadas, antes de divulgação pública recomenda-se adicionar CAPTCHA e rate limit por IP em Edge Function/gateway, bem como PIN individual. Não trate o nome como prova de identidade.
- A configuração `photo_retention_days` começa em `0`. A retenção automática só acontece depois de implantar e agendar a Edge Function indicada abaixo; quando ativa, apaga a foto e o registro correspondente e deixa trilha de auditoria. A aplicação não apaga registros/fotos concluídos silenciosamente.
- A limpeza disponível no painel remove somente fotos de intenções expiradas sem registro confirmado. Não apaga fotos de registros concluídos.
- O volume de 2.200 fotos/mês depende do plano Supabase, tamanho médio das imagens e retenção escolhida. Monitore armazenamento, banda e limites do projeto; exporte backups conforme a política da empresa.
- A validação de tipo/tamanho no navegador é conveniência; o RPC, o bucket e as restrições de banco validam novamente os dados. Nenhum mecanismo comprova a autenticidade da foto ou coordenada sem controle independente do dispositivo.

## Arquivos principais

- `index.html`, `login.html`, `admin.html`, `operador.html`: páginas públicas, administrativas e de registro.
- `css/`: estilos gerais, painel e operador.
- `js/config.js`: URL/chave pública Supabase e configuração do bucket.
- `js/auth.js`, `js/admin.js`, `js/dashboard.js`, `js/operadores.js`, `js/obras.js`, `js/registros.js`, `js/relatorios.js`, `js/operador.js`: autenticação e funcionalidades.
- `banco.sql`: esquema, RLS, funções, bucket e seeds.
- `supabase/functions/cleanup-retention/index.ts`: rotina agendada opcional para aplicar a retenção de fotos.

## Ativar retenção automática (opcional)

Por segurança, `photo_retention_days` começa em `0` (sem expiração). A rotina só será executada depois de implantar e agendar a Edge Function:

1. Instale e autentique a [Supabase CLI](https://supabase.com/docs/guides/cli) em uma máquina de administração, associe esta pasta ao projeto (`supabase link --project-ref SEU_PROJECT_REF`) e implante:

   ```text
   supabase functions deploy cleanup-retention --no-verify-jwt
   ```

2. Gere um segredo aleatório forte e cadastre-o como `RETENTION_JOB_SECRET` nas secrets das Edge Functions do projeto. O deploy usa `--no-verify-jwt` para aceitar a chamada do Cron; a função exige e valida esse segredo próprio em cada requisição. Não coloque esse segredo no frontend nem no repositório. A função usa `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` do ambiente seguro do Supabase; essa chave permanece exclusivamente no servidor.
3. Crie no Supabase Vault um segredo chamado `w2_retention_job_secret` com o mesmo valor de `RETENTION_JOB_SECRET`.
4. Habilite `pg_cron` e `pg_net` nas extensões do projeto e agende a chamada diária no SQL Editor, substituindo o project ref:

   ```sql
   select cron.schedule(
     'w2-photo-retention',
     '0 7 * * *',
     $job$
       select net.http_post(
         url := 'https://SEU_PROJECT_REF.supabase.co/functions/v1/cleanup-retention',
         headers := jsonb_build_object(
           'Content-Type', 'application/json',
           'x-retention-secret',
           (select decrypted_secret from vault.decrypted_secrets
            where name = 'w2_retention_job_secret')
         ),
         body := '{}'::jsonb
       );
     $job$
   );
   ```

   O horário do Cron é UTC. Ajuste-o conforme a operação; a comparação de retenção usa o `received_at` do servidor.
5. Valide primeiro em projeto de teste. Quando habilitada, a rotina exclui o objeto privado e o registro correspondente após o prazo definido em Configurações. O trigger de auditoria anota cada exclusão. Não configure um prazo de retenção antes de confirmar a obrigação legal/contratual da empresa e os backups.

Para remover um agendamento já criado: `select cron.unschedule('w2-photo-retention');`. A execução da rotina não depende de um computador local ligado.

## Diagnóstico básico

- “Supabase não configurado”: confira URL/chave pública em `js/config.js`.
- Envio recusado ou dados digitados não aparecendo: confirme execução completa da versão atualizada do `banco.sql`, autenticação anônima habilitada e conexão ativa.
- Upload recusado: confirme HTTPS, bucket privado existente, tipo/tamanho do arquivo e validade da sessão anônima.
- Fotos sem visualização: confira políticas de leitura no Storage e se a sessão atual consta em `administrators`.
- Sem localização/mapa: permita localização no dispositivo; tiles do mapa e bibliotecas externas precisam de acesso à internet.
- Login administrativo sem autorização: confira se o UUID do usuário Auth foi cadastrado em `public.administrators`.

