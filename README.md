# Livros

Site estático para aprender o que um livro ensina, decidindo antes de ler a explicação. Sem API, sem servidor e sem chave.

## Acrescentar um livro

1. Coloque o arquivo de dados em `livros/`, no mesmo formato de `never-split.json` e com um `livro.id` próprio.
2. Acrescente uma linha em `livros/index.json`: `{ "arquivo": "nome.json" }`.

O campo opcional `folha` lista os itens escritos que formam a tela "Minha folha".

O PDF do livro nunca entra aqui: cada pessoa escolhe o seu em Ajustes, e ele fica só no aparelho.

O leitor usa [pdf.js](https://mozilla.github.io/pdf.js/) (Apache 2.0), em `vendor/pdfjs`.
