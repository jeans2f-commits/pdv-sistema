const express = require('express');
const router = express.Router();
const db = require('./db');

// ROTA PARA TRAZER OS INDICADORES FINANCEIROS DO DASHBOARD
router.get('/resumo', async (req, res) => {
  try {
    // 1. Calcula o valor total do estoque parado hoje (Quantidade Atual * Preço de Custo)
    const queryEstoque = await db.query(`
      SELECT COALESCE(SUM(quantidade_atual * preco_custo_unitario), 0) AS valor_total_estoque 
      FROM insumos
    `);

    // 2. Calcula o faturamento bruto totalizado de todas as vendas realizadas
    const queryVendas = await db.query(`
      SELECT COALESCE(SUM(total_venda), 0) AS faturamento_total 
      FROM pedidos
    `);

    // 3. Conta quantos produtos estão com preço de venda abaixo do ideal sugerido pela margem
    const queryDefasados = await db.query(`
      SELECT COUNT(*) AS produtos_defasados
      FROM (
        SELECT p.preco_venda,
               COALESCE(SUM(ft.quantidade_gasta * i.preco_custo_unitario), 0) AS custo_total
        FROM produtos p
        LEFT JOIN ficha_tecnica ft ON p.id = ft.produto_id
        LEFT JOIN insumos i ON ft.insumo_id = i.id
        GROUP BY p.id
      ) as sub
      WHERE custo_total > 0 AND preco_venda < (custo_total / (1 - (20.00 / 100))) 
      -- Usando a base de 20% para a verificação rápida de defasagem generalizada
    `);

    res.json({
      valorEstoque: parseFloat(queryEstoque.rows[0].valor_total_estoque),
      faturamentoTotal: parseFloat(queryVendas.rows[0].faturamento_total),
      produtosDefasados: parseInt(queryDefasados.rows[0].produtos_defasados)
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ erro: "Erro ao gerar indicadores do dashboard." });
  }
});

module.exports = router;