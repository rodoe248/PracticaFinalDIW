import express from "express";

const app = express();
const PORT = 3000;

app.use(express.json());

app.get ('/api/salud', (req, res) => {
    res.json({ estado: 'ok', fecha: new Date().toISOString() });
});


app.listen(PORT, () => {
    console.log(`Servidor listo en http://localhost:${PORT}`);
});