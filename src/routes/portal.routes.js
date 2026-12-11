import { Router } from 'express';
import { obtenerEstadoCuenta } from '../services/estadoCuenta.service.js';

const router = Router();

// GET /api/portal/estado-cuenta
// No recibe ningún id: el socio se identifica con su token (req.usuario.id).
// Así es imposible pedir el estado de cuenta de otra persona (prevención de IDOR).
router.get('/estado-cuenta', async (req, res) => {
  const estado = await obtenerEstadoCuenta(req.usuario.id);
  res.json(estado);
});

export default router;