const express = require('express');
const router = express.Router();
const db = require('./db');
const { verificarToken } = require('./auth'); // 🔒 Importa a catraca de segurança

// ============================================================================
// AUTO-CORREÇÕES AUTOMÁTICAS E CRÍTICAS
// ============================================================================
db.query(`ALTER TABLE historico_compras RENAME COLUMN preco_unitario TO preco_pago`).catch(() => {});
db.query(`ALTER TABLE historico_compras ADD COLUMN IF NOT EXISTS preco_pago NUMERIC(10,2) DEFAULT 0.00`).catch(() => {});
db.query(`ALTER TABLE historico_compras ADD COLUMN IF NOT EXISTS data_compra TIMESTAMP DEFAULT CURRENT_TIMESTAMP`).catch(() => {});
// Limpa os NaNs globais
db.query(`UPDATE insumos SET quantidade_atual = 0 WHERE quantidade_atual IS NULL`).catch(() => {});

// APLICA A CATRACA: Daqui para baixo, ninguém passa sem o Token JWT válido
router.use(verificarToken);

// ============================================================================
// 1. LISTAR TODOS OS INSUMOS (Isolado por Filial)
// ============================================================================
router.get('/', async (req, res) => {
    const empresa_id = req.usuario.empresa_id; // Pega o ID da empresa vindo do crachá

    try {
        const query = await db.query('SELECT * FROM insumos WHERE empresa_id = $1 ORDER BY nome ASC', [empresa_id]);
        res.json(query.rows);
    } catch (err) {
        res.status(500).json({ erro: "Erro ao buscar insumos." });
    }
});

// ============================================================================
// 2. CADASTRAR NOVO INSUMO (Com Transação Segura)
// ============================================================================
router.post('/', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    let { nome, unidade_medida, quantidade_atual, preco_custo_unitario } = req.body;
    
    // Força que seja um número válido ou zero
    quantidade_atual = parseFloat(quantidade_atual) || 0;
    preco_custo_unitario = parseFloat(preco_custo_unitario) || 0;

    const client = await db.connect();

    try {
        await client.query('BEGIN'); // Inicia transação

        // Salva o insumo amarrado à empresa
        const novoInsumo = await client.query(
            'INSERT INTO insumos (nome, unidade_medida, quantidade_atual, preco_custo_unitario, empresa_id) VALUES ($1, $2, $3, $4, $5) RETURNING *',
            [nome, unidade_medida, quantidade_atual, preco_custo_unitario, empresa_id]
        );

        // Registra a quantidade inicial no histórico para o CMV começar preenchido (amarrado à empresa)
        await client.query(
            'INSERT INTO historico_compras (insumo_id, quantidade_comprada, preco_pago, empresa_id) VALUES ($1, $2, $3, $4)',
            [novoInsumo.rows[0].id, quantidade_atual, preco_custo_unitario, empresa_id]
        );

        await client.query('COMMIT');
        res.status(201).json({ mensagem: "Insumo cadastrado com sucesso!", insumo: novoInsumo.rows[0] });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ erro: "Erro ao cadastrar o insumo." });
    } finally {
        client.release();
    }
});

// ============================================================================
// 3. ATUALIZAR CUSTO, ESTOQUE E GRAVAR NO HISTÓRICO DE COMPRAS (Isolado)
// ============================================================================
router.put('/atualizar-custo', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    let { insumo_id, novo_custo, nova_quantidade } = req.body;
    
    novo_custo = parseFloat(novo_custo) || 0;
    nova_quantidade = parseFloat(nova_quantidade) || 0;

    const client = await db.connect();

    try {
        await client.query('BEGIN'); // Inicia transação

        // A MÁGICA DE CORREÇÃO: COALESCE(quantidade_atual, 0) evita o erro de NaN
        const updateResult = await client.query(
            'UPDATE insumos SET preco_custo_unitario = $1, quantidade_atual = COALESCE(quantidade_atual, 0) + $2 WHERE id = $3 AND empresa_id = $4 RETURNING id',
            [novo_custo, nova_quantidade, insumo_id, empresa_id]
        );

        // Bloqueio extra: se o insumo não for desta filial, aborta
        if (updateResult.rows.length === 0) {
            throw new Error("Insumo não encontrado no estoque desta filial.");
        }

        // Removemos a trava de quantidade. Agora, MESMO QUE COMPRE "0" ITENS, 
        // ele regista no histórico para forçar a mudança do Custo Médio no CMV
        await client.query(
            'INSERT INTO historico_compras (insumo_id, quantidade_comprada, preco_pago, empresa_id) VALUES ($1, $2, $3, $4)',
            [insumo_id, nova_quantidade, novo_custo, empresa_id]
        );

        await client.query('COMMIT');
        res.json({ mensagem: "Estoque atualizado e histórico de compras registrado!" });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error("ERRO AO ATUALIZAR:", err);
        res.status(500).json({ erro: err.message || "Erro ao atualizar insumo." });
    } finally {
        client.release();
    }
});

module.exports = router;