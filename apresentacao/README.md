# Apresentação do Ajuri

- [Slides para apresentar em PDF](Ajuri.pdf)
- [Roteiro de fala em PDF](Roteiro-Ajuri.pdf)
- [Roteiro editável](Roteiro.md)

## Versão HTML

Gere `Ajuri.html` com o comando abaixo e abra o arquivo no navegador. O HTML inclui os 14 slides, o tucano e a fonte; depois de gerado, funciona sem internet e sem iniciar o site.

Use **Apresentar** para abrir em tela cheia, as setas para navegar e **Esc** para sair. As **Notas de fala** ficam logo abaixo dos slides no modo de leitura.

Comece pela origem do nome Ajuri. Em seguida, explique a doação pela Lace, o saldo do cofre, o sorteio e as duas maiorias da comunidade. Depois, apresente o contrato Aiken, a CIP-33 e a conferência dos registros. Os slides finais mostram os dois caminhos para apoiar a Biblioteca e a ordem da apresentação ao vivo, da doação ao painel de gestão.

## Atualizar os slides

Edite [apresentacao-ajuri.canvas.tsx](apresentacao-ajuri.canvas.tsx) e execute na raiz do repositório:

```bash
bun install --frozen-lockfile
bun run build:slides
```

O comando regenera `apresentacao/Ajuri.html`. Para exportar os PDFs, instale as bibliotecas com `python -m pip install -r requirements.txt` em um ambiente virtual e rode `python apresentacao/export-pdfs.py --chromium CAMINHO_DO_CHROME`. Versione os fontes e os PDFs. O HTML é gerado localmente.
