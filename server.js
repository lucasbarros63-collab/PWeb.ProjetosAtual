require('dotenv').config(); // Carrega as variáveis secretas do arquivo .env
const express = require('express');
const session = require('express-session');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt'); // Importa o bcrypt para criptografar as senhas
const app = express();

// Configurações do Express e EJS
app.set('view engine', 'ejs');
app.use(express.urlencoded({ extended: true }));

// Configuração de Sessão (Gerencia quem está logado)
app.use(session({
    secret: 'chave-secreta-poesia',
    resave: false,
    saveUninitialized: true
}));

// --- CONEXÃO COM O MONGODB ATLAS ---
mongoose.connect(process.env.MONGO_URI)
.then(() => {
    console.log('Conectado ao MongoDB Atlas com sucesso!');
}).catch(err => {
    console.error('Erro ao conectar ao MongoDB:', err);
});

// --- DEFINIÇÃO DOS MODELOS (SCHEMAS) ---
const usuarioSchema = new mongoose.Schema({
    nome: { type: String, required: true, unique: true }, // Nome único obrigatório
    email: { type: String, required: true, unique: true },
    senha: { type: String, required: true }
});
const Usuario = mongoose.model('Usuario', usuarioSchema);

const poemaSchema = new mongoose.Schema({
    autorNome: { type: String, required: true },
    titulo: { type: String, required: true },
    conteudo: { type: String, required: true },
    curtidasPor: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' }],
    comentarios: [{
        autorNome: String,
        texto: String,
        data: { type: Date, default: Date.now }
    }]
}, { timestamps: true });
const Poema = mongoose.model('Poema', poemaSchema);

// Middleware para passar o usuário logado para todas as telas (views)
app.use((req, res, next) => {
    res.locals.usuarioLogado = req.session.usuario || null;
    next();
});

// --- ROTAS DE AUTENTICAÇÃO ---

app.get('/cadastro', (req, res) => res.render('cadastro', { erro: null }));

app.post('/cadastro', async (req, res) => {
    try {
        const { nome, email, senha } = req.body;
        
        // Verifica se já existe um usuário com o mesmo e-mail ou com o mesmo nome
        const usuarioExistente = await Usuario.findOne({ $or: [{ email }, { nome }] });
        if (usuarioExistente) {
            return res.render('cadastro', { erro: 'E-mail ou Nome de usuário já cadastrados!' });
        }

        // Criptografa a senha antes de salvar no banco
        const senhaCriptografada = await bcrypt.hash(senha, 10);

        // Cria e salva o novo usuário com a senha segura e nome único
        const novoUsuario = await Usuario.create({ 
            nome, 
            email, 
            senha: senhaCriptografada 
        });

        req.session.usuario = novoUsuario;
        res.redirect('/');
    } catch (err) {
        console.error(err);
        res.render('cadastro', { erro: 'Erro ao cadastrar usuário.' });
    }
});

// Rota GET para exibir a tela de login
app.get('/login', (req, res) => {
    res.render('login', { erro: null });
});

// Rota POST para processar o login com validação do bcrypt
app.post('/login', async (req, res) => {
    try {
        const { email, senha } = req.body;
        
        // Busca o usuário apenas pelo e-mail
        const usuario = await Usuario.findOne({ email });

        // Compara a senha digitada com o hash salvo no banco
        const senhaCorreta = usuario ? await bcrypt.compare(senha, usuario.senha) : false;

        if (!usuario || !senhaCorreta) {
            return res.render('login', { erro: 'E-mail ou senha incorretos!' });
        }

        req.session.usuario = usuario;
        res.redirect('/');
    } catch (err) {
        console.error(err);
        res.render('login', { erro: 'Erro no login.' });
    }
});

app.get('/logout', (req, res) => {
    req.session.destroy();
    res.redirect('/');
});

// --- ROTAS DO FEED E POEMAS ---

// Feed Principal
app.get('/', async (req, res) => {
    try {
        const poemas = await Poema.find().sort({ createdAt: -1 });
        res.render('index', { poemas });
    } catch (err) {
        console.error(err);
        res.status(500).send('Erro ao carregar o feed.');
    }
});

// Rota de Pesquisa
app.get('/pesquisar', async (req, res) => {
    try {
        const termo = (req.query.q || '').toLowerCase();
        
        const poemasFiltrados = await Poema.find({
            $or: [
                { titulo: { $regex: termo, $options: 'i' } },
                { conteudo: { $regex: termo, $options: 'i' } },
                { autorNome: { $regex: termo, $options: 'i' } }
            ]
        });

        res.render('index', { poemas: poemasFiltrados });
    } catch (err) {
        console.error(err);
        res.status(500).send('Erro na pesquisa.');
    }
});

// Publicar Poema
app.post('/publicar', async (req, res) => {
    if (!req.session.usuario) return res.redirect('/login');

    try {
        const { titulo, conteudo } = req.body;
        await Poema.create({
            autorNome: req.session.usuario.nome,
            titulo,
            conteudo,
            curtidasPor: [],
            comentarios: []
        });

        res.redirect('/');
    } catch (err) {
        console.error(err);
        res.status(500).send('Erro ao publicar poema.');
    }
});

// Curtir / Descurtir
app.post('/curtir/:id', async (req, res) => {
    if (!req.session.usuario) return res.redirect('/login');

    try {
        const poema = await Poema.findById(req.params.id);
        if (poema) {
            const usuarioId = req.session.usuario._id;
            const index = poema.curtidasPor.findIndex(id => id.toString() === usuarioId.toString());

            if (index === -1) {
                poema.curtidasPor.push(usuarioId);
            } else {
                poema.curtidasPor.splice(index, 1);
            }
            await poema.save();
        }
    } catch (err) {
        console.error(err);
    }

    res.redirect('/');
});

// Visualizar um Poema e Comentários
app.get('/poema/:id', async (req, res) => {
    try {
        const poema = await Poema.findById(req.params.id);
        if (!poema) return res.redirect('/');
        res.render('poema', { poema });
    } catch (err) {
        console.error(err);
        res.redirect('/');
    }
});

// Comentar em um Poema
app.post('/comentar/:id', async (req, res) => {
    if (!req.session.usuario) return res.redirect('/login');

    try {
        const poema = await Poema.findById(req.params.id);
        if (poema) {
            poema.comentarios.push({
                autorNome: req.session.usuario.nome,
                texto: req.body.texto
            });
            await poema.save();
        }
        res.redirect(`/poema/${req.params.id}`);
    } catch (err) {
        console.error(err);
        res.status(500).send('Erro ao comentar.');
    }
});

app.listen(3000, () => console.log('Servidor rodando em http://localhost:3000'));