const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const bcrypt = require('bcryptjs');

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

// --- CONEXIÓN A MONGODB ---
const MONGO_URI ='mongodb+srv://alfonxere_db_user:M9QErBdDOqv71WSh@photicker.7upct6y.mongodb.net/PhotickerDB?retryWrites=true&w=majority&appName=Photicker';
if (!MONGO_URI) {
    console.error('❌ Falta la variable MONGO_URI en el entorno (.env).');
    process.exit(1);
}

mongoose.connect(MONGO_URI)
    .then(async () => {
        console.log('✅ Conectado a MongoDB Atlas');
        await asegurarUsuariosBase();
    })
    .catch(err => console.error('❌ Error de conexión:', err));

// --- MODELO (Mantenemos tu estructura) ---
const gastoSchema = new mongoose.Schema({
    userId: { type: String, required: true, index: true },
    id: { type: String, required: true },
    restaurante: String,
    restauranteId: String,
    fecha: Date,
    totalGasto: Number,
    productos: Array,
    participantes: Array,
    modo: String,
    notas: String,
    valoracion: Object,
    deudas: Object,
}, { timestamps: true });

gastoSchema.index({ userId: 1, id: 1 }, { unique: true });

const Gasto = mongoose.model('Gasto', gastoSchema);

const userSchema = new mongoose.Schema({
    email: { type: String, required: true, unique: true, index: true },
    passwordHash: { type: String, required: true },
    nombre: { type: String, default: 'Usuario' },
    esAdmin: { type: Boolean, default: false },
}, { timestamps: true });

const Usuario = mongoose.model('Usuario', userSchema);

const normalizarEmail = (email) => String(email || '').trim().toLowerCase();

const asegurarUsuariosBase = async () => {
    await Usuario.deleteOne({ email: 'admin@gmail.com' });

    const usuariosBase = [
        { email: 'user@gmail.com', password: '12345678', nombre: 'Usuario', esAdmin: false },
    ];

    for (const user of usuariosBase) {
        const existe = await Usuario.findOne({ email: user.email });
        if (existe) continue;
        const hash = await bcrypt.hash(user.password, 10);
        await Usuario.create({
            email: user.email,
            passwordHash: hash,
            nombre: user.nombre,
            esAdmin: user.esAdmin,
        });
    }
};

const prepararPayload = (userId, ticket) => {
    const totalGasto = ticket.totalGasto ?? (Array.isArray(ticket.productos)
        ? ticket.productos.reduce((acc, p) => acc + (Number(p.precio || 0) * Number(p.cantidad || 1)), 0)
        : undefined);

    return {
        userId,
        id: String(ticket.id || ''),
        restaurante: ticket.restaurante,
        restauranteId: ticket.restauranteId,
        fecha: ticket.fecha ? new Date(ticket.fecha) : new Date(),
        totalGasto,
        productos: Array.isArray(ticket.productos) ? ticket.productos : [],
        participantes: Array.isArray(ticket.participantes) ? ticket.participantes : [],
        modo: ticket.modo,
        notas: ticket.notas,
        valoracion: ticket.valoracion ?? null,
        deudas: ticket.deudas ?? {},
    };
};

// --- RUTA API ---
const guardarTicket = async (req, res) => {
    try {
        const userId = String(req.body.userId || '').trim();
        const ticket = req.body.ticket || req.body.gasto || req.body;

        if (!userId || !ticket || !ticket.id) {
            return res.status(400).send({ error: 'userId y ticket.id son obligatorios' });
        }

        const payload = prepararPayload(userId, ticket);
        const actualizado = await Gasto.findOneAndUpdate(
            { userId, id: payload.id },
            payload,
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        return res.status(201).send({ mensaje: 'Guardado con exito', ticket: actualizado });
    } catch (e) {
        console.error('Error al guardar:', e.message);
        return res.status(400).send({ error: e.message });
    }
};

app.post('/guardar-gasto', guardarTicket);
app.post('/tickets', guardarTicket);

app.get('/tickets', async (req, res) => {
    try {
        const userId = String(req.query.userId || '').trim();
        if (!userId) {
            return res.status(400).send({ error: 'userId es obligatorio' });
        }

        const tickets = await Gasto.find({ userId }).sort({ fecha: -1 });
        return res.status(200).send(tickets);
    } catch (e) {
        console.error('Error al obtener tickets:', e.message);
        return res.status(400).send({ error: e.message });
    }
});

app.delete('/tickets/:id', async (req, res) => {
    try {
        const userId = String(req.query.userId || '').trim();
        const ticketId = String(req.params.id || '').trim();

        if (!userId || !ticketId) {
            return res.status(400).send({ error: 'userId y ticketId son obligatorios' });
        }

        const resultado = await Gasto.deleteOne({ userId, id: ticketId });
        return res.status(200).send({ eliminado: resultado.deletedCount || 0 });
    } catch (e) {
        console.error('Error al eliminar ticket:', e.message);
        return res.status(400).send({ error: e.message });
    }
});

// --- RUTAS DE AUTENTICACIÓN ---
app.post('/auth/register', async (req, res) => {
    try {
        const email = normalizarEmail(req.body.email);
        const password = String(req.body.password || '');
        const nombre = String(req.body.nombre || 'Usuario').trim();

        if (!email || !password) {
            return res.status(400).send({ error: 'email y password son obligatorios' });
        }
        if (password.length < 8) {
            return res.status(400).send({ error: 'password minimo 8 caracteres' });
        }

        const existente = await Usuario.findOne({ email });
        if (existente) {
            return res.status(409).send({ error: 'El usuario ya existe' });
        }

        const passwordHash = await bcrypt.hash(password, 10);
        const nuevo = await Usuario.create({
            email,
            passwordHash,
            nombre,
            esAdmin: false,
        });

        return res.status(201).send({
            user: {
                email: nuevo.email,
                nombre: nuevo.nombre,
                esAdmin: nuevo.esAdmin,
            },
        });
    } catch (e) {
        console.error('Error al registrar:', e.message);
        return res.status(400).send({ error: e.message });
    }
});

app.post('/auth/login', async (req, res) => {
    try {
        const email = normalizarEmail(req.body.email);
        const password = String(req.body.password || '');

        if (!email || !password) {
            return res.status(400).send({ error: 'email y password son obligatorios' });
        }

        const usuario = await Usuario.findOne({ email });
        if (!usuario) {
            return res.status(401).send({ error: 'Credenciales incorrectas' });
        }

        const valido = await bcrypt.compare(password, usuario.passwordHash);
        if (!valido) {
            return res.status(401).send({ error: 'Credenciales incorrectas' });
        }

        return res.status(200).send({
            user: {
                email: usuario.email,
                nombre: usuario.nombre,
                esAdmin: usuario.esAdmin,
            },
        });
    } catch (e) {
        console.error('Error al iniciar sesion:', e.message);
        return res.status(400).send({ error: e.message });
    }
});

// Arrancamos el servidor
const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Servidor funcionando en el puerto ${PORT}`);
});