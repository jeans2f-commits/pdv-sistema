const express = require('express');
const router = express.Router();
const db = require('./db');
const { verificarToken } = require('./auth'); // 🔒 Importa a catraca de segurança

// APLICA A CATRACA: Daqui para baixo, ninguém passa sem o Token JWT válido
router.use(verificarToken);

// ============================================================================
// ROTAS DE CONTROLO DE CAIXA (Agora 100% isoladas por empresa_id)
// ============================================================================

// 1. VERIFICAR STATUS DO CAIXA ATUAL DA EMPRESA
router.get('/status', async (req, res) => {
    const empresa_id = req.usuario.empresa_id; // Pega o ID da empresa vindo do crachá

    try {
        const caixaAberto = await db.query(
            "SELECT * FROM sessoes_caixa WHERE status = 'ABERTO' AND empresa_id = $1 ORDER BY id DESC LIMIT 1", 
            [empresa_id]
        );
        
        if (caixaAberto.rows.length === 0) {
            return res.json({ aberto: false });
        }

        const caixa = caixaAberto.rows[0];

        const vendasDinheiro = await db.query(`
            SELECT COALESCE(SUM(total_venda), 0) as total 
            FROM pedidos 
            WHERE forma_pagamento = 'DINHEIRO' AND data_pedido >= $1 AND empresa_id = $2
        `, [caixa.data_abertura, empresa_id]);

        const vendasOutros = await db.query(`
            SELECT COALESCE(SUM(total_venda), 0) as total 
            FROM pedidos 
            WHERE forma_pagamento != 'DINHEIRO' AND data_pedido >= $1 AND empresa_id = $2
        `, [caixa.data_abertura, empresa_id]);

        const movs = await db.query(`
            SELECT 
                COALESCE(SUM(CASE WHEN tipo = 'SUPRIMENTO' THEN valor ELSE 0 END), 0) as suprimentos,
                COALESCE(SUM(CASE WHEN tipo = 'SANGRIA' THEN valor ELSE 0 END), 0) as sangrias
            FROM movimentacoes_caixa 
            WHERE caixa_id = $1 AND empresa_id = $2
        `, [caixa.id, empresa_id]);

        const totalDinheiroVendas = parseFloat(vendasDinheiro.rows[0].total);
        const totalOutrosVendas = parseFloat(vendasOutros.rows[0].total);
        const totalSuprimentos = parseFloat(movs.rows[0].suprimentos);
        const totalSangrias = parseFloat(movs.rows[0].sangrias);
        const valorInicial = parseFloat(caixa.valor_inicial);

        const saldoCalculadoDinheiro = valorInicial + totalDinheiroVendas + totalSuprimentos - totalSangrias;

        res.json({
            aberto: true,
            caixa_id: caixa.id,
            data_abertura: caixa.data_abertura,
            valor_inicial: valorInicial,
            vendas_dinheiro: totalDinheiroVendas,
            vendas_outros: totalOutrosVendas,
            suprimentos: totalSuprimentos,
            sangrias: totalSangrias,
            saldo_esperado_dinheiro: saldoCalculadoDinheiro
        });

    } catch (err) {
        console.error("Erro no status do caixa:", err);
        res.status(500).json({ erro: "Erro ao verificar status do caixa." });
    }
});

// 2. ABRIR CAIXA
router.post('/abrir', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    let { valor_inicial } = req.body;
    
    if(typeof valor_inicial === 'string') {
        valor_inicial = valor_inicial.replace(',', '.');
    }
    const valorTratado = parseFloat(valor_inicial) || 0;

    try {
        const verificar = await db.query("SELECT id FROM sessoes_caixa WHERE status = 'ABERTO' AND empresa_id = $1", [empresa_id]);
        if (verificar.rows.length > 0) {
            return res.status(400).json({ erro: "Já existe um caixa aberto para esta filial!" });
        }

        const novoCaixa = await db.query(
            "INSERT INTO sessoes_caixa (valor_inicial, status, empresa_id) VALUES ($1, 'ABERTO', $2) RETURNING *",
            [valorTratado, empresa_id]
        );
        res.status(201).json(novoCaixa.rows[0]);
    } catch (err) {
        console.error("ERRO AO ABRIR CAIXA:", err);
        res.status(500).json({ erro: "Erro interno no servidor ao abrir o caixa." });
    }
});

// 3. REGISTAR MOVIMENTAÇÃO (SANGRIA OU SUPRIMENTO)
router.post('/movimentar', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    let { caixa_id, tipo, valor, descricao } = req.body;
    
    if(typeof valor === 'string') valor = valor.replace(',', '.');
    const valorTratado = parseFloat(valor) || 0;

    try {
        const novaMov = await db.query(
            "INSERT INTO movimentacoes_caixa (caixa_id, tipo, valor, descricao, empresa_id) VALUES ($1, $2, $3, $4, $5) RETURNING *",
            [caixa_id, tipo, valorTratado, descricao, empresa_id]
        );
        res.status(201).json(novaMov.rows[0]);
    } catch (err) {
        console.error("ERRO MOVIMENTAÇÃO:", err);
        res.status(500).json({ erro: "Erro ao registar movimentação." });
    }
});

// 4. FECHAR CAIXA
router.post('/fechar', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    let { caixa_id, valor_informado } = req.body;
    
    if(typeof valor_informado === 'string') valor_informado = valor_informado.replace(',', '.');
    const valorTratado = parseFloat(valor_informado) || 0;

    try {
        await db.query(
            "UPDATE sessoes_caixa SET data_fechamento = CURRENT_TIMESTAMP, valor_fechamento_informado = $1, status = 'FECHADO' WHERE id = $2 AND empresa_id = $3",
            [valorTratado, caixa_id, empresa_id]
        );
        res.json({ mensagem: "Caixa fechado com sucesso!" });
    } catch (err) {
        console.error("ERRO FECHAR CAIXA:", err);
        res.status(500).json({ erro: "Erro ao fechar o caixa." });
    }
});

module.exports = router;