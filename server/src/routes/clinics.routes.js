const express = require('express');
const authGuard = require('../middleware/authGuard');
const { listVerifiedClinics } = require('../controllers/clinics.controller');

const router = express.Router();

router.use(authGuard);
router.get('/', listVerifiedClinics);

module.exports = router;
