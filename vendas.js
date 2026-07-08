const express = require('express');
const router = express.Router();
const db = require('./db');
const { verificarToken } = require('./auth'); // 🔒 Importa a catraca de segurança

// ============================================================================
// AUTO-CORREÇÃO DO BANCO: Alinha as colunas para receber múltiplos itens e notas
// ============================================================================
db.query('ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS cliente_id INT').catch(() => {});
db.query('ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS taxa_entrega NUMERIC(10,2) DEFAULT 0.00').catch(() => {});
db.query('ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS forma_pagamento VARCHAR(50)').catch(() => {});
db.query('ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS troco_para NUMERIC(10,2) DEFAULT 0.00').catch(() => {});
// Cria a coluna de observações por item na comanda
db.query('ALTER TABLE itens_pedido ADD COLUMN IF NOT EXISTS observacao VARCHAR(255)').catch(() => {});

// APLICA A CATRACA: Daqui para baixo, ninguém passa sem o Token JWT válido
router.use(verificarToken);

// ============================================================================
// ROTA PARA REGISTRAR VENDA (AGORA SUPORTA MÚLTIPLOS ITENS E É ISOLADA POR FILIAL)
// ============================================================================
router.post('/', async (req, res) => {
    const empresa_id = req.usuario.empresa_id; // Pega o ID da filial/restaurante do operador
    const { cliente_id, taxa_entrega, forma_pagamento, troco_para, itens } = req.body;
    
    if (!itens || !Array.isArray(itens) || itens.length === 0) {
        return res.status(400).json({ erro: "O pedido precisa ter pelo menos um produto." });
    }

    const client = await db.connect(); 

    try {
        await client.query('BEGIN');

        let subtotal_pedido = 0;
        const itens_processados = [];

        // 1. Varre a lista de produtos (garantindo que pertencem à empresa logada)
        for (let item of itens) {
            const produtoResult = await client.query(
                'SELECT nome, preco_venda FROM produtos WHERE id = $1 AND empresa_id = $2', 
                [item.produto_id, empresa_id]
            );
            
            if (produtoResult.rows.length === 0) {
                throw new Error(`Produto não localizado no cardápio desta filial.`);
            }

            const preco_venda = parseFloat(produtoResult.rows[0].preco_venda);
            const quantidade = parseInt(item.quantidade) || 1;
            subtotal_pedido += (preco_venda * quantidade);

            itens_processados.push({
                produto_id: item.produto_id,
                quantidade: quantidade,
                observacao: item.observacao || ''
            });
        }

        const total_geral = subtotal_pedido + parseFloat(taxa_entrega || 0);

        // 2. Conta quantos pedidos este cliente já fez na vida NAQUELA FILIAL
        let numero_pedido_cliente = 1;
        if (cliente_id) {
            const countResult = await client.query(
                'SELECT COUNT(id) as total_pedidos FROM pedidos WHERE cliente_id = $1 AND empresa_id = $2', 
                [cliente_id, empresa_id]
            );
            numero_pedido_cliente = parseInt(countResult.rows[0].total_pedidos) + 1;
        }

        // 3. Salva o cabeçalho do pedido amarrado à empresa
        const pedidoResult = await client.query(
            `INSERT INTO pedidos (cliente_id, total_venda, taxa_entrega, forma_pagamento, troco_para, empresa_id) 
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
            [cliente_id || null, total_geral, taxa_entrega || 0, forma_pagamento, troco_para || 0, empresa_id]
        );
        const pedidoId = pedidoResult.rows[0].id;

        // 4. Grava cada item amarrado à empresa (para acionar os gatilhos de baixa de insumos corretamente)
        for (let item of itens_processados) {
            await client.query(
                'INSERT INTO itens_pedido (pedido_id, produto_id, quantidade, observacao, empresa_id) VALUES ($1, $2, $3, $4, $5)',
                [pedidoId, item.produto_id, item.quantidade, item.observacao, empresa_id]
            );
        }

        await client.query('COMMIT');
        
        res.status(201).json({ 
            mensagem: "Venda registrada com múltiplos itens!",
            numero_pedido_cliente: numero_pedido_cliente 
        });

    } catch (err) {
        await client.query('ROLLBACK'); 
        console.error("ERRO AO SALVAR VENDA COMPLEXA:", err);
        res.status(500).json({ erro: err.message || "Erro ao registrar venda." });
    } finally {
        client.release();
    }
});

// ============================================================================
// ROTA PARA HISTÓRICO (AGORA AGRUPA OS PRODUTOS E FILTRA POR FILIAL)
// ============================================================================
router.get('/historico', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;

    try {
        const query = `
            SELECT 
                p.id, 
                p.data_pedido as criado_em, 
                COALESCE(c.nome, 'Cliente Balcão') as cliente, 
                STRING_AGG(ip.quantidade || 'x ' || prod.nome || COALESCE(' (' || NULLIF(ip.observacao, '') || ')', ''), ', ') as itens,
                p.total_venda, 
                p.forma_pagamento,
                'Concluído' as status
            FROM pedidos p
            LEFT JOIN clientes c ON c.id = p.cliente_id
            JOIN itens_pedido ip ON ip.pedido_id = p.id
            JOIN produtos prod ON prod.id = ip.produto_id
            WHERE p.empresa_id = $1
            GROUP BY p.id, c.nome
            ORDER BY p.data_pedido DESC
        `;
        const result = await db.query(query, [empresa_id]);
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ erro: "Erro ao carregar histórico." });
    }
});

module.exports = router;