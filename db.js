const { Pool } = require('pg');

// Conexão direta com o seu banco de dados oficial no Google Cloud
const connectionString = process.env.DATABASE_URL || 'postgresql://postgres:ySj,g"ODP3T4gK0|@35.199.99.153:5432/pdv_saas';

const pool = new Pool({
    connectionString: connectionString,
    // O Google exige SSL para aceitar conexões externas com segurança
    ssl: { rejectUnauthorized: false }
});

module.exports = {
    query: (text, params) => pool.query(text, params),
    connect: () => pool.connect()
};