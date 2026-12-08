# Arquivos de exemplo para importação

Dados **fictícios** (pessoas, e-mails `@exemplo.com.br` e `@escola-exemplo.com.br`), em dois formatos idênticos: `.csv` (separador `;`, UTF-8) e `.xlsx`. Servem para treinar e testar em *Gerenciar › Importar*; **não use em produção** com dados reais misturados.

| Arquivo | Área | Colunas | Linhas |
|---|---|---|---|
| `01-turmas` | Turmas | nome, nivel, turno, ano | 3 |
| `02-alunos` | Alunos | nome, nascimento, turma, responsavel, email_responsavel | 12 |
| `03-responsaveis` | Responsáveis | nome, email, telefone, aluno | 8 |
| `04-equipe` | Equipe | nome, email, perfil | 8 |
| `05-livros` | Livros | titulo, autor, codigo, exemplares | 10 |
| `06-eventos` | Eventos | titulo, data, hora, local | 6 |

## Ordem e pré-requisitos
1. **Antes de tudo**, em *Turmas*, cadastre o nível **Ensino Fundamental I** e os turnos **Manhã** e **Tarde** (o importador de turmas só usa níveis e turnos que já existem).
2. Importe **01-turmas**, depois **02-alunos** (as turmas precisam existir), depois **03-responsaveis** (os alunos precisam existir; o aluno é achado pelo nome).
3. **04-equipe**, **05-livros** e **06-eventos** são independentes.

## O que cada arquivo demonstra
- **Alunos:** Alice e Miguel são irmãos e têm a **mesma mãe e o mesmo e-mail**: o sistema cria **um** cadastro de responsável e liga aos dois. O parentesco não precisa de coluna (entra como "Responsável").
- **Responsáveis:** segundo responsável de oito alunos, ligado pelo nome do aluno.
- **Equipe:** cada pessoa vira um **convite** (o link sai em *Equipe › Gerar novo link*). Todos os perfis do exemplo são atribuíveis pela **administração**; a secretaria só atribui professor, auxiliar, biblioteca, cozinha e enfermagem (os demais ficam como erro da linha).
- **Livros:** quem importa é a biblioteca ou a administração.
- **Eventos:** valem para a escola toda. As datas são de dezembro de 2026 a abril de 2027; evento com data **passada** é recusado, então ajuste as datas se usar o arquivo depois disso.

## Repetir a importação
Importar o mesmo arquivo de novo **não inclui nada**: tudo aparece como "já existe". Isso também vale entre `.csv` e `.xlsx`.

## Conferido
Os seis arquivos foram importados de verdade numa cópia do banco, em ordem, nos dois formatos: 3 turmas, 12 alunos, 8 responsáveis, 8 convites de equipe, 10 livros e 6 eventos, sem erros; a segunda importação não incluiu nada.
