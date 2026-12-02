

## Central 5.0: visual novo

Padrão visual MLF BRASIL, com fonte Sora e as cores #0B1C2D, #1E3A5F, #2563EB, #22C55E, #EF4444, #F59E0B e #E5E7EB. Ícones em traço. No celular a navegação fica numa barra embaixo; em tela larga, num trilho lateral.

- **Início:** indicadores de vendas, pedidos, ROAS e pendências (com a variação contra ontem), faturamento dos 7 dias (total, variação contra os 7 dias anteriores e média por dia), ações rápidas, alerta "Precisa de você agora" e status dos computadores.
- **Resolver:** chips por urgência (Tudo, Urgentes, Para ação, Pode esperar), filtros por tópico e por marketplace, cartões compactos (cliente, valor, prazo e motivo) e devoluções vencidas em destaque.
- **Lojas:** cada loja com a sua marca, o status da conexão e os indicadores do dia, um resumo das lojas e atalhos para anúncios, desempenho e configurações.


## Central 5.1: "Faça isso" na devolução

Na tela da devolução, o campo **🤖 Faça isso** recebe uma instrução em texto, por exemplo: "Ofereça R$ 4,00 para comprar os parafusos; se não aceitar, aguarde a devolução". Vai para a fila com `{action:"dev", op:"fa", code, texto}`. Com "fazer assim nas próximas" marcado, o texto vai prefixado com `[sempre] `.

A extensão (6.1.0 ou mais nova) entende a instrução, oferece pelo Duoke e continua conforme a resposta do cliente. O campo `fx` da devolução mostra o que o robô está fazendo.


## Central 5.5: meta de anúncios

No Início aparece o andamento da meta de anúncios de cada conta (extensão 6.7.0, campo `mta`: `c` conta, `n` nome, `l` loja, `a` meta, `at` ativos agora, `i` ativos no início, `cr` cópias criadas, `er` erros, `s` situação, `mo` motivo, `f` prazo, `h` criadas hoje, `mh` meta do dia, `no` observação): barra de progresso, ⏸ Pausar, ▶️ Retomar e ✖️ Cancelar (comando `ctl`/`mta`, `s` = `pausar`, `retomar` ou `cancelar`, `key` = conta). A meta é criada pelo chat do Gerente ("a Shopee tem que chegar a 2000 anúncios em 7 dias").

## Central 5.4: novos anúncios sugeridos (Shopee Ads)

No Início, abaixo de "Precisa de você agora", aparecem os produtos que o Gerente sugere anunciar no Shopee Ads (extensão 6.6.0, campo `adn`: `i`, `n`, `it`, `v` veredito, `o` orçamento/dia, `r` meta de ROAS, `e` equilíbrio, `p` preço, `l` lucro/un, `q` vendas 30 dias, `s` situação, `m` motivo, `er` erro, `c` campanha):

- ✅ Criar anúncio (com confirmação) e ✖️ Recusar (não sugere de novo por 30 dias) — comando `ctl`/`adn` com `s` = `ok` ou `nao`;
- sem sugestões pendentes: botão "Procurar agora" (`s` = `buscar`).

## Central 5.3: aba Erros

Os erros dos robôs (vídeos, envios, pausas, bloqueios) não vão mais para o chat do Telegram; ficam na aba **Erros** (extensão 6.5.0, campo `er`: `i`, `at`, `ua`, `t`, `m`, `c`, `n` repetições, `l` lido):

- resumo de não lidos, últimas 24 h e total; filtro Não lidos / Todos;
- cada erro com quando aconteceu, quantas vezes repetiu e a mensagem;
- ✔ Lido, 🗑 Apagar, "Marcar tudo como lido" e "Limpar a lista" (comando `ctl`/`er` com `s` = `lido`, `apagar`, `tudo-lido`, `limpar`);
- número de não lidos no botão da aba.

No Telegram fica só o resumo do dia (com a contagem de erros) e as mensagens do Gerente Geral.

## Central 5.2: aba Agenda

A aba **Agenda** reúne as tarefas agendadas de todos os computadores:

- resumo de ativas, pausadas e erros das últimas 24 h, e a próxima execução;
- cada horário com próxima e última execução e os botões ▶ Agora, ⏸ Pausar / ⏵ Retomar e 🗑;
- "Pausar todos os horários" de uma mesma tarefa;
- últimas execuções com o erro e onde parou (campo `agh`, publicado pela extensão 6.3.0);
- criação de tarefa.

As ações usam o comando `ctl`/`ag` de sempre, na conta certa (`data-ci`).
