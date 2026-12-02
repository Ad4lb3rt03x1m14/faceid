# Validação na máquina com câmera

## Conteúdo e pré-requisitos

Este pacote contém o aplicativo, testes automatizados, modelo de configuração e documentação de configuração do Azure Face. Não inclui `.env`, backups de credenciais, fotos de participantes nem executável Node.js. Não usa banco nem exige `npm install`.

Use uma estação Windows com:

- Node.js 22.16 ou superior, disponibilizado pelo time de TI. O Node pode estar no PATH ou ser um runtime portátil autorizado em `runtime/node.exe`. Não é necessário ter Codex na estação. Use um runtime compatível com a arquitetura e as dependências do Windows de destino.
- Microsoft Edge com câmera disponível e permissão para usá-la; a inicialização abre explicitamente esse navegador.
- Acesso de saída HTTPS/443 ao endpoint Azure configurado, incluindo resolução DNS e regras de rede do recurso.
- Credencial do recurso Azure Face habilitado para reconhecimento facial e Verify.
- Fotos autorizadas de referência para os participantes.

O aplicativo deve rodar **na mesma estação em que a câmera está conectada**. O endereço `127.0.0.1` aponta para a própria estação. Este pacote não publica o serviço na rede e não deve ser acessado de outra máquina pelo IP do servidor.

## Preparação

1. Copie o ZIP para a estação de teste e extraia todo o conteúdo. Não execute os arquivos dentro do ZIP.
2. Na pasta extraída `azure-face-demo`, copie `.env.example` para `.env`. Se iniciar o aplicativo antes disso, o iniciador cria a cópia e pede o preenchimento.
3. Preencha `AZURE_FACE_ENDPOINT` e `AZURE_FACE_KEY` no `.env`, obtendo os valores pelo canal corporativo apropriado. Se aproveitar a configuração já validada na estação de desenvolvimento, transfira o `.env` separadamente pelo procedimento interno de segredos. Não o inclua em e-mails, prints ou pacotes de distribuição.
4. Mantenha `FACE_REFERENCES_DIR=./data/referencias` no destino. Coloque ali, separadamente, as fotos autorizadas, por exemplo `ana.jpg`. Um único rosto por arquivo, nomes de pessoas (acentos permitidos), JPEG/PNG de 1 KB a 6 MB, até 10 imagens. Fotos com o mesmo nome e extensões diferentes são agrupadas como uma pessoa.
5. Confirme que a câmera funciona na estação e não está ocupada por outro aplicativo. Para câmera USB, selecione o dispositivo correto nas configurações de câmera do navegador.
6. Execute `INICIAR.cmd` por duplo clique. Ele usa o Node portátil em `runtime/node.exe` ou o Node do PATH. Alternativa no PowerShell: `.\start.ps1`; para um executável em outra pasta, `.\start.ps1 -NodePath 'C:\caminho\node.exe'`.
7. O Microsoft Edge abre automaticamente em `http://127.0.0.1:3001` na própria estação. Confira **V1.2.0** no cabeçalho. Caso altere `PORT`, use a porta correspondente. Mantenha a janela do aplicativo aberta. Não é necessário executar como administrador.

Se a política corporativa bloquear um iniciador, use o procedimento autorizado pelo time de TI. Com Node já disponível, o comando direto na pasta é:

```powershell
node --env-file=.env src/server.mjs
```

## Roteiro com câmera

1. Clique em **Abrir câmera** e permita o uso da câmera para a página local.
2. Posicione um participante cadastrado, com apenas um rosto visível, olhando de frente e com iluminação suficiente.
3. Clique em **Capturar foto**. Confira a prévia e clique em **Identificar pessoa**.
4. Confirme o nome da pessoa e o arquivo retornado. Por exemplo, para `ana.jpg`, deve apresentar `ana` e `ana.jpg`. Use a captura da câmera, diferente da foto de referência.
5. Repita com cada participante cadastrado, incluindo pelo menos duas pessoas distintas quando disponíveis, para conferir a associação correta dos nomes.
6. Repita com um participante autorizado ausente da pasta: o resultado esperado é **Pessoa não identificada**.
7. Envie uma imagem sem rosto e uma com dois rostos: o aplicativo deve retornar erro explícito, sem apresentar um nome.
8. Confira também a alternativa de **seleção de foto**, **Limpar** e **Fechar câmera**.
9. Opcionalmente, em uma pasta de referências de teste separada, copie a mesma pessoa para dois nomes diferentes e selecione essa pasta em `FACE_REFERENCES_DIR`; reinicie o app. A tentativa deve ser recusada como ambígua quando a diferença entre as pontuações ficar abaixo da margem. Restaure a pasta normal após o teste.

### Comparação automática (v1.2.0)

Selecione o intervalo (padrão: 20 segundos) e clique em **Iniciar comparação automática**. Confira pelo menos três ciclos com o contador de comparação aumentando e uma prévia nova a cada ciclo. Troque o participante entre ciclos e confira o nome correspondente. O intervalo começa após a resposta anterior, portanto uma comparação lenta adia a próxima captura.

Clique em **Parar comparação automática** e confirme que não surgem novos ciclos após a comparação em andamento concluir. Inicie novamente e confirme que volta a comparar. **Fechar câmera** deve interromper a captura e os próximos ciclos. Uma resposta 429 causa espera de 60 segundos; confira a cota Azure antes de reduzir o intervalo. Erros de configuração/rede interrompem o automático e exigem nova ação após a correção.

No modo manual, a câmera também permanece aberta e cada clique em **Identificar pessoa** captura uma imagem atual, permitindo novas comparações sem reabrir o dispositivo. O botão **Capturar foto** atualiza a prévia sem fechar a câmera.

Anote os resultados reais: data, estação, navegador, câmera, nome esperado, nome/arquivo retornado e eventual código de erro. Não inclua chave Azure ou imagens pessoais no registro compartilhado.

Uma pontuação não é uma probabilidade de acerto. Os critérios de aceitação são didáticos; não reduza o limiar apenas para fazer um teste passar. Este exemplo não executa prova de vida e não deve liberar acesso ou autenticar usuários.

## Diagnóstico e encerramento

- `GET http://127.0.0.1:3001/api/health`: verifica apenas o aplicativo local, não a integração Azure.
- `AZURE_CONNECTION`: conferir acesso HTTPS ao endpoint, DNS, firewall/proxy e certificado. Não desabilitar TLS.
- `AZURE_401` / `AZURE_403`: conferir recurso/chave, habilitação de reconhecimento e regras de rede.
- `AZURE_429`: aguardar e conferir a cota do recurso. Cada tentativa com N referências usa 1 + 2N chamadas.
- `REFERENCES_COUNT`: conferir fotos na pasta configurada; o pacote contém apenas o arquivo de instruções.
- Câmera não abre: conferir permissão do site e do Windows, dispositivo selecionado e uso por outros aplicativos. Use upload para separar falha de câmera de falha de integração.
- Porta ocupada: encerrar a instância anterior ou configurar `PORT` no `.env` e reiniciar.

Para encerrar, feche a câmera na página e pressione **Ctrl+C** na janela do aplicativo. Exclua as fotos e a credencial da estação de teste conforme o procedimento interno ao terminar a validação.

## Testes automatizados e limites da validação anterior

Com Node no PATH, execute `node --test`. Se usar o runtime portátil: `.\runtime\node.exe --test`.

Os testes automatizados cobrem os ciclos, recuperação, espera do primeiro frame, agrupamento de referências e abertura do Edge. A identificação real por Detect/Verify foi validada na estação de desenvolvimento usando uma imagem cadastrada como entrada (teste de integração, sem medir precisão com uma captura nova). A validação biométrica e da câmera no destino deve seguir o roteiro acima e registrar os resultados reais. O status de referência não substitui novo teste no ambiente de destino.

O passo a passo completo de configuração Azure e o contrato da API estão em `README.md`.
