# FaceID — exemplo com Microsoft Azure Face

Aplicação de referência para desenvolvedores integrarem captura de imagem com o **Microsoft Azure Face**. Identifica uma pessoa comparando uma foto da câmera ou um arquivo enviado com as imagens de uma pasta privada e retorna o nome da pessoa e o arquivo correspondente.

O cadastro é simulado pelos arquivos; a comparação facial é feita de verdade no Azure. **Não utiliza banco de dados, PersonGroup nem cadastro persistente de pessoas no serviço.**

## Funcionalidades

- Captura pela câmera e envio de imagens JPEG ou PNG.
- Identificação manual ou automática com intervalo configurável.
- Retorno de nome, arquivo e pontuação de similaridade.
- Resultados distintos para identificação, ausência de correspondência e ambiguidade.
- Várias fotos com o mesmo nome agrupadas como uma pessoa.
- Nomes com acentos e espaços internos.
- Inicialização no **Microsoft Edge**.
- Backend em Node.js e interface em HTML, CSS e JavaScript, sem dependências npm externas.

## Requisitos

- Windows com **Node.js 22.16 ou superior** e Microsoft Edge.
- Câmera disponível e autorizada no Windows e no navegador, ou uma foto para envio manual.
- Recurso Azure Face com endpoint, chave e habilitação para reconhecimento facial/Verify.
- Acesso HTTPS de saída ao endpoint do recurso.
- Imagens de referência de participantes autorizados.

O serviço deve executar na mesma máquina conectada à câmera. O endereço local padrão é `http://127.0.0.1:3001`; o servidor aceita conexões apenas em loopback.

## Início rápido

### 1. Obter o código

```powershell
git clone https://github.com/Ad4lb3rt03x1m14/faceid.git
cd faceid
```

Não é necessário executar `npm install`.

### 2. Configurar o ambiente

Crie o arquivo local somente se ele ainda não existir:

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
}
```

Edite `.env` com os valores do seu recurso. Exemplo com placeholders:

```dotenv
AZURE_FACE_ENDPOINT=https://seu-recurso.cognitiveservices.azure.com
AZURE_FACE_KEY=preencha-localmente
FACE_CONFIDENCE_THRESHOLD=0.70
FACE_AMBIGUITY_MARGIN=0.10
FACE_REFERENCES_DIR=./data/referencias
PORT=3001
```

A chave deve ficar apenas no backend. **Não versione `.env`, backups, credenciais ou fotos pessoais.** O arquivo `.env.example` contém somente um modelo sem segredos.

### 3. Adicionar as referências

Coloque as fotos na pasta privada:

```text
data/referencias/
  LEIA-ME.txt
  ana.jpg
  ana.png
  bruno.jpeg
```

Nesse exemplo, `ana.jpg` e `ana.png` representam a mesma pessoa. Se a captura corresponder a Ana, o backend devolve `ana` e o arquivo de referência que obteve a maior pontuação.

Regras:

- De 1 a 10 imagens, cada uma com exatamente um rosto, preferencialmente frontal e bem iluminado.
- JPEG ou PNG entre 1 KB e 6 MB, com extensão compatível com o conteúdo.
- Nome com 1 a 50 caracteres, começando por letra; aceita letras, acentos, números, espaços internos, hífen e sublinhado.
- Maiúsculas/minúsculas não distinguem a identidade; nomes diferentes representam pessoas diferentes.
- Uma referência inválida interrompe a tentativa inteira, sem retornar resultado parcial.

As imagens são relidas em cada tentativa. Adicionar, substituir ou remover fotos não exige reiniciar o processo. A pasta não é servida por HTTP e seu conteúdo, exceto o arquivo de instruções, está excluído do Git.

### 4. Iniciar

No Windows, execute **INICIAR.cmd** por duplo clique ou, no PowerShell:

```powershell
.\start.ps1
```

Com Node no PATH, também é possível executar:

```powershell
node --env-file=.env src/server.mjs
```

O servidor abre o **Microsoft Edge** automaticamente. Se não conseguir abrir o Edge, informa a URL no terminal sem trocar para outro navegador.

Os iniciadores procuram um runtime existente; não instalam componentes. O PowerShell aceita um caminho explícito:

```powershell
.\start.ps1 -NodePath 'C:\ferramentas\node\node.exe'
```

Também há suporte a `AZURE_FACE_NODE_PATH` e a um runtime portátil autorizado em `runtime/node.exe`. Para conferir somente o runtime:

```powershell
.\start.ps1 -CheckRuntime
```

Mantenha a janela do processo aberta. Para encerrar, feche a câmera na página e pressione **Ctrl+C** no terminal. Alterações no `.env` exigem reinício.

## Configuração do Azure Face

1. Acesse o [portal Azure](https://portal.azure.com/) com a conta corporativa e selecione a assinatura e o grupo de recursos de teste.
2. Verifique a elegibilidade e solicite as capacidades necessárias pelo [formulário oficial de reconhecimento facial](https://aka.ms/facerecognition). A operação Verify tem acesso limitado; criar um recurso ou conseguir detectar rostos não comprova essa habilitação. A documentação informa suporte aos recursos limitados nas camadas S0/E0, e não na F0. Consulte a [política de acesso limitado da Microsoft](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/computer-vision/limited-access-identity?view=foundry-classic).
3. Crie o recurso **Face** na região e camada disponíveis para sua assinatura e aprovação. Revise os termos apresentados no portal.
4. Em **Keys and Endpoint / Chaves e ponto de extremidade**, obtenha o endpoint e uma chave do mesmo recurso. Preencha esses valores somente no `.env` ou no ambiente protegido do backend.
5. Use apenas a origem HTTPS no endpoint, como `https://seu-recurso.cognitiveservices.azure.com`, sem acrescentar `/face/v1.2`.
6. Confira o acesso de rede: o backend precisa alcançar o recurso por HTTPS/443, respeitando firewall, redes selecionadas ou endpoint privado configurados na organização.
7. Confira cotas e cobrança antes dos testes automáticos. Com **N imagens de referência**, cada tentativa completa usa **1 + 2N chamadas**: uma detecção da captura e duas operações por referência.
8. Execute o aplicativo e valide com fotos autorizadas. Use outra captura da mesma pessoa e também uma pessoa ausente do cadastro.

Este exemplo autentica o backend com chave de recurso. Não exige registro de aplicação no Microsoft Entra ID. A conta de Microsoft 365, isoladamente, não fornece o recurso Azure Face nem a habilitação das operações.

## Uso da câmera e modo automático

Para o modo manual, clique em **Abrir câmera** e permita o uso do dispositivo. **Capturar foto** atualiza a prévia; **Identificar pessoa** captura um frame atual se a câmera estiver aberta. Com a câmera fechada, usa a foto selecionada.

Para o modo automático:

1. Escolha o intervalo: 10, 20, 30 ou 60 segundos; padrão de 20 segundos.
2. Clique em **Iniciar comparação automática**.
3. Confira os resultados e o contador de comparações.
4. Clique em **Parar comparação automática** ao terminar.

A abertura aguarda até 10 segundos por um frame utilizável. Cada ciclo captura uma foto nova e o próximo intervalo começa após a resposta anterior, evitando sobreposição de chamadas. Parar o automático cancela os próximos ciclos; uma comparação em andamento pode concluir. Fechar a câmera ou sair da página interrompe os ciclos e cancela a requisição do navegador.

Uma resposta 429 causa espera de 60 segundos antes de novo ciclo. Ausência ou múltiplos rostos na captura permitem tentar no próximo intervalo; erros de referência, configuração, rede ou timeout interrompem o automático para correção.

## Como a identificação funciona

```text
Câmera ou arquivo → backend local → Azure Detect/Verify → decisão → nome e arquivo
                         ↑
                pasta privada de referências
```

O backend usa a API REST Face v1.2:

1. Detecta o rosto da entrada e de cada referência com `detection_03`, `recognition_04` e `returnFaceId=true`.
2. Compara cada par pela operação **Verify Face to Face**.
3. Agrupa as referências pelo nome da pessoa e mantém a melhor pontuação de cada identidade.
4. Exige `isIdentical=true`, pontuação mínima e distância suficiente da segunda pessoa para confirmar a identidade.

A aplicação procura entre várias referências usando verificações **1:1 sucessivas**; não chama a operação Identify da API. Os valores de limiar e margem são didáticos e precisam de calibração no conjunto de teste. A pontuação não representa uma probabilidade de acerto.

Os `faceId` têm TTL solicitado de 300 segundos. O aplicativo não grava capturas nem resultados no disco; as referências originais permanecem na pasta e a prévia permanece no navegador até ser limpa ou a página ser fechada. O processamento e a retenção do lado Azure seguem as [políticas de dados e privacidade do Face](https://learn.microsoft.com/en-us/legal/cognitive-services/face/data-privacy-security).

## API local

`POST /api/identify` recebe o conteúdo binário da imagem, com `Content-Type: image/jpeg` ou `image/png`. Não aceita multipart, base64 ou caminho de arquivo do cliente. A API valida Host e Origin contra a URL de loopback configurada.

Exemplo de resposta identificada:

```json
{
  "status": "identified",
  "name": "ana",
  "filename": "ana.jpg",
  "confidence": 0.93
}
```

Outros resultados HTTP 200: `{"status":"not_found"}` ou `{"status":"ambiguous"}`.

Erros têm o formato `{"error":{"code":"FACE_COUNT","message":"..."}}`.

| HTTP | Situação |
|---|---|
| 400 / 413 / 415 | Imagem inválida, tamanho excedido ou tipo não suportado. |
| 403 | Host ou Origin não permitido. |
| 422 | Cadastro inválido ou quantidade de rostos inadequada. |
| 429 | Outra tentativa em andamento ou limite de chamadas do Azure. |
| 502 / 504 | Erro do Azure, conexão ou timeout. |
| 500 | Falha interna; detalhes privados não são devolvidos. |

`GET /api/health` informa a versão e a saúde do processo local. **Não valida referências nem a conexão com o Azure.**

## Testes e validação

```powershell
node --test
```

Os testes automatizados não precisam de credenciais nem acesso ao Azure. Cobrem seleção de identidade, ambiguidade, referências, contrato HTTP, erros, concorrência, ciclos automáticos, espera da câmera e abertura do Edge com câmera/rede controladas nos testes.

Para validação real na estação com câmera, siga [VALIDAR-NA-AREA-DE-TESTE.md](VALIDAR-NA-AREA-DE-TESTE.md). Execute os fluxos com participantes cadastrados e ausentes, verifique múltiplos ciclos, parada/reinício e recuperação após falhas. Testes automatizados ou a comparação de uma foto com ela mesma não comprovam precisão em capturas novas.

## Gerar pacote de teste

```powershell
.\package.ps1
```

O script gera um ZIP e seu SHA256 em `dist/` usando uma lista explícita de arquivos. O pacote não inclui credenciais, fotos pessoais, backups ou runtime Node. Configure esses elementos separadamente no destino. A geração do pacote não envia arquivos ao GitHub.

## Segurança e versionamento

O `.gitignore` exclui arquivos de ambiente e seus backups, referências pessoais, credenciais, chaves privadas, pacotes, logs, runtime e configurações locais de infraestrutura. Somente `.env.example`, preenchido com placeholders, deve ser versionado como modelo de configuração.

Antes de um commit, revise os caminhos e o conteúdo efetivamente adicionados:

```powershell
git status --short
git diff --cached --name-only
git diff --cached
```

Não use `git add -f` para incluir credenciais, fotos ou artefatos excluídos. O `.gitignore` não remove arquivos que já foram versionados nem apaga seu histórico. Caso um segredo já tenha sido publicado, revogue/rotacione a credencial e trate a remoção do histórico antes de continuar a distribuição.

Não publique imagens dos participantes, resultados pessoais de testes, capturas de tela com dados identificáveis, endpoints reais da organização ou arquivos de configuração em issues, commits e releases.

## Limitações

- Exemplo local para uma pasta pequena de referências; não é uma configuração de produção.
- Sem prova de vida, autenticação de usuários ou autorização para acesso. Uma foto ou tela pode ser reconhecida.
- Sem persistência de tentativas, sessões de usuário ou trilha de auditoria.
- Uma comparação por vez no processo; timeout de 15 segundos por chamada ao Azure e 90 segundos por tentativa no backend.
- Uso em produção requer projeto específico para cadastro confiável, prova de vida, segurança de sessão, autorização e calibração dos critérios.

## Estrutura

```text
src/                         backend e cliente Azure
public/                      interface, câmera e modo automático
test/                        testes sem serviço externo
data/referencias/LEIA-ME.txt  instruções para referências privadas
.env.example                 modelo sem segredos
start.ps1                    iniciador PowerShell
INICIAR.cmd                  iniciador Windows
package.ps1                  empacotamento por lista explícita
VALIDAR-NA-AREA-DE-TESTE.md   roteiro de validação real
```

## Documentação Microsoft

- [Visão geral do Azure Face](https://learn.microsoft.com/en-us/azure/ai-services/face/overview-identity).
- [Detect — API REST v1.2](https://learn.microsoft.com/en-us/rest/api/face/face-detection-operations/detect?view=rest-face-v1.2).
- [Verify Face to Face — API REST](https://learn.microsoft.com/en-us/rest/api/face/face-recognition-operations/verify-face-to-face).
- [Prova de vida](https://learn.microsoft.com/en-us/azure/ai-services/face/tutorials/liveness).
