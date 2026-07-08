const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const masterRouter = require('./master');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// Importação de Rotas
const auth = require('./auth'); // Sistema de Login/Segurança
const clientesRouter = require('./clientes');
const produtosRouter = require('./produtos');
const vendasRouter = require('./vendas');
const insumosRouter = require('./insumos');
const caixaRouter = require('./caixa');


app.use(express.json());
app.use(express.static('public')); 
app.set('io', io);

// Rotas Base
app.use('/auth', auth.router); 
app.use('/clientes', clientesRouter);
app.use('/produtos', produtosRouter);
app.use('/vendas', vendasRouter);
app.use('/insumos', insumosRouter);
app.use('/caixa', caixaRouter);
app.use('/master', masterRouter);

server.listen(3000, () => {
    console.log("Servidor SaaS rodando em http://localhost:3000");
});