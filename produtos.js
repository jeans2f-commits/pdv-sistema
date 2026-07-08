const express = require('express');
const router = express.Router();
const db = require('./db');
const { verificarToken } = require('./auth'); // 🔒 Importa a catraca de segurança

// ============================================================================
// AUTO-CORREÇÕES AUTOMÁTICAS (Ajustadas para SaaS)
// ============================================================================
// Remove a trava antiga de nome único global e cria uma trava de nome único POR EMPRESA
db.query(`CREATE TABLE IF NOT EXISTS categorias (id SERIAL PRIMARY KEY, nome VARCHAR(100) NOT NULL, empresa_id INT DEFAULT 1)`).catch(() => {});
db.query(`ALTER TABLE categorias ADD COLUMN IF NOT EXISTS empresa_id INT DEFAULT 1 REFERENCES empresas(id) ON DELETE CASCADE`).catch(() => {});
db.query(`ALTER TABLE produtos ADD COLUMN IF NOT EXISTS categoria_id INT REFERENCES categorias(id) ON DELETE SET NULL`).catch(() => {});
db.query(`ALTER TABLE categorias DROP CONSTRAINT IF EXISTS categorias_nome_key`).catch(() => {});
db.query(`ALTER TABLE categorias DROP CONSTRAINT IF EXISTS categorias_nome_empresa_unique`).catch(() => {});
db.query(`ALTER TABLE categorias ADD CONSTRAINT categorias_nome_empresa_unique UNIQUE (nome, empresa_id)`).catch(() => {});

// APLICA A CATRACA: Daqui para baixo, ninguém passa sem o Token JWT válido
router.use(verificarToken);

// ============================================================================
// ROTAS DE CATEGORIAS (100% Isoladas)
// ============================================================================
router.get('/categorias', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    try {
        const result = await db.query('SELECT * FROM categorias WHERE empresa_id = $1 ORDER BY nome ASC', [empresa_id]);
        res.json(result.rows);
    } catch (err) { res.status(500).json({ erro: "Erro ao listar categorias." }); }
});

router.post('/categorias', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    const { nome } = req.body;
    try {
        const result = await db.query(
            'INSERT INTO categorias (nome, empresa_id) VALUES ($1, $2) RETURNING *', 
            [nome, empresa_id]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) { res.status(500).json({ erro: "Erro ao criar categoria. Nome já existe na filial." }); }
});

router.delete('/categorias/:id', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    const { id } = req.params;
    try {
        await db.query('DELETE FROM categorias WHERE id = $1 AND empresa_id = $2', [id, empresa_id]);
        res.json({ mensagem: "Categoria excluída com sucesso!" });
    } catch (err) { res.status(500).json({ erro: "Erro ao excluir categoria." }); }
});

// ============================================================================
// ROTAS DE PRODUTOS E CMV (100% Isoladas)
// ============================================================================
router.get('/', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    try {
        const query = `
            SELECT p.*, 
            COALESCE(c.nome, p.categoria, 'Sem Categoria') as categoria_exibicao,
            COALESCE((
                SELECT SUM(ft.quantidade_gasta * i.preco_custo_unitario) 
                FROM fichas_tecnicas ft 
                JOIN insumos i ON i.id = ft.insumo_id 
                WHERE ft.produto_id = p.id AND ft.empresa_id = $1
            ), 0) as custo_total_cmv
            FROM produtos p 
            LEFT JOIN categorias c ON p.categoria_id = c.id
            WHERE p.empresa_id = $1
            ORDER BY p.nome ASC
        `;
        const result = await db.query(query, [empresa_id]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ erro: "Erro ao listar produtos." });
    }
});

router.post('/', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    const { nome, preco_venda, margem_esperada_porcentagem, categoria_id } = req.body;
    try {
        const result = await db.query(
            `INSERT INTO produtos (nome, preco_venda, margem_esperada_porcentagem, categoria_id, empresa_id) 
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [nome, preco_venda, margem_esperada_porcentagem, categoria_id || null, empresa_id]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) { res.status(500).json({ erro: "Erro ao cadastrar." }); }
});

router.put('/atualizar-margem', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    const { margem_global } = req.body;
    try {
        await db.query('UPDATE produtos SET margem_esperada_porcentagem = $1 WHERE empresa_id = $2', [margem_global, empresa_id]);
        res.json({ mensagem: "Margem atualizada para todos os produtos da sua loja!" });
    } catch (err) { res.status(500).json({ erro: "Erro na atualização." }); }
});

router.put('/:id', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    const { id } = req.params;
    const { nome, preco_venda, categoria_id } = req.body;
    try {
        await db.query(
            'UPDATE produtos SET nome = $1, preco_venda = $2, categoria_id = $3 WHERE id = $4 AND empresa_id = $5',
            [nome, preco_venda, categoria_id || null, id, empresa_id]
        );
        res.json({ mensagem: "Produto atualizado!" });
    } catch (err) { res.status(500).json({ erro: "Erro ao atualizar." }); }
});

router.delete('/:id', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    const { id } = req.params;
    try {
        // Primeiro limpa a ficha técnica atrelada ao produto e à empresa
        await db.query('DELETE FROM fichas_tecnicas WHERE produto_id = $1 AND empresa_id = $2', [id, empresa_id]);
        // Depois deleta o produto da empresa
        await db.query('DELETE FROM produtos WHERE id = $1 AND empresa_id = $2', [id, empresa_id]);
        res.json({ mensagem: "Excluído com sucesso!" });
    } catch (err) { res.status(500).json({ erro: "Erro ao excluir." }); }
});

// ============================================================================
// ANALÍTICA DE FICHA TÉCNICA
// ============================================================================
router.get('/:id/ficha-tecnica-analitica', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    const { id } = req.params;
    const { inicio, fim } = req.query;
    try {
        const query = `
            SELECT i.id as insumo_id, i.nome, i.unidade_medida, 
                   COALESCE(ft.quantidade_gasta, 0) as quantidade_gasta,
                   COALESCE((
                       SELECT AVG(preco_pago) FROM historico_compras 
                       WHERE insumo_id = i.id AND data_compra::DATE BETWEEN $2::DATE AND $3::DATE AND empresa_id = $4
                   ), i.preco_custo_unitario) as preco_medio
            FROM insumos i
            LEFT JOIN fichas_tecnicas ft ON ft.insumo_id = i.id AND ft.produto_id = $1 AND ft.empresa_id = $4
            WHERE i.empresa_id = $4
            ORDER BY i.nome ASC
        `;
        const result = await db.query(query, [id, inicio, fim, empresa_id]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json([]); 
    }
});

// ============================================================================
// SALVAR FICHA TÉCNICA EM LOTE
// ============================================================================
router.post('/:id/ficha-tecnica-bulk', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    const { id } = req.params; // ID do produto
    const { ingredientes } = req.body;
    
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        
        // Verifica se o produto de fato pertence à filial logada para evitar injeções
        const verificaProd = await client.query('SELECT id FROM produtos WHERE id = $1 AND empresa_id = $2', [id, empresa_id]);
        if(verificaProd.rows.length === 0) throw new Error("Produto não encontrado na sua filial.");

        // Apaga a ficha atual da filial
        await client.query('DELETE FROM fichas_tecnicas WHERE produto_id = $1 AND empresa_id = $2', [id, empresa_id]);
        
        // Insere a nova composição amarada à filial
        for (let ing of ingredientes) {
            await client.query(
                'INSERT INTO fichas_tecnicas (produto_id, insumo_id, quantidade_gasta, empresa_id) VALUES ($1, $2, $3, $4)',
                [id, ing.insumo_id, ing.qtd, empresa_id]
            );
        }
        
        await client.query('COMMIT');
        res.json({ mensagem: "Ficha salva com segurança!" });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error("ERRO SALVAR FICHA:", err);
        res.status(500).json({ erro: "Erro ao salvar ficha." });
    } finally {
        client.release();
    }
});

module.exports = router;