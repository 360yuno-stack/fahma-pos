const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const axios = require('axios');
const Invoice = require('../models/Invoice');
const Settings = require('../models/Settings');
const { protect } = require('../middleware/auth');
const {
  getGeminiApiKey,
  extractInvoicesFromBuffer,
  analyzeAndSaveInvoice
} = require('../utils/invoiceExtractor');

// Configuración de almacenamiento de Multer
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const dir = path.join(__dirname, '../../uploads/invoices');
    if (!fs.existsSync(dir)){
      fs.mkdirSync(dir, { recursive: true });
    }
    cb(null, dir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ 
  storage: storage,
  fileFilter: (req, file, cb) => {
    // Permitir PDFs, imágenes y excels/docs
    const filetypes = /jpeg|jpg|png|webp|heic|heif|pdf|xlsx|xls|csv|doc|docx/;
    const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
    if (extname) {
      return cb(null, true);
    }
    cb(new Error('Formato de archivo no soportado. Sube PDF, Excel o Imágenes.'));
  }
});

// GET /api/invoices/ai-status - Comprobar si la lectura automática con IA está configurada
router.get('/ai-status', async (req, res) => {
  try {
    const { key, source } = await getGeminiApiKey();
    res.json({
      success: true,
      configured: Boolean(key),
      source
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/invoices/ai-config - Guardar clave API de Gemini en Settings
router.put('/ai-config', protect, async (req, res) => {
  try {
    const trimmedKey = String(req.body?.geminiApiKey || '').trim();
    if (trimmedKey) {
      // Validar clave con una llamada ligera antes de guardarla
      try {
        await axios.get(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(trimmedKey)}`,
          { timeout: 10000 }
        );
      } catch (apiErr) {
        const msg = apiErr.response?.data?.error?.message || 'La clave API de Gemini no es válida o no tiene permisos.';
        return res.status(400).json({ success: false, message: msg });
      }
    }

    let settings = await Settings.findOne().select('+geminiApiKey');
    if (!settings) {
      settings = await Settings.create({ restaurantName: 'FAHMA', geminiApiKey: trimmedKey });
    } else {
      settings.geminiApiKey = trimmedKey;
      await settings.save();
    }

    res.json({
      success: true,
      configured: Boolean(trimmedKey),
      message: trimmedKey
        ? 'Clave de IA (Gemini) guardada y verificada correctamente'
        : 'Clave de IA eliminada'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/invoices - Listar facturas filtradas por año, trimestre y sección
router.get('/', async (req, res) => {
  try {
    const { year, quarter, section } = req.query;
    const filter = {};
    if (year) filter.year = parseInt(year);
    if (quarter) filter.quarter = parseInt(quarter);

    const targetSection = (section || 'asesoria').trim().toLowerCase();
    if (targetSection === 'asesoria') {
      // Incluir documentos antiguos que no tienen campo section definido
      filter.$or = [
        { section: 'asesoria' },
        { section: { $exists: false } },
        { section: '' },
        { section: null }
      ];
    } else {
      filter.section = targetSection;
    }

    const invoices = await Invoice.find(filter)
      .select('-fileData')
      .populate('uploadedBy', 'firstName lastName username')
      .sort({ createdAt: -1 })
      .allowDiskUse(true);

    res.json({
      success: true,
      data: invoices
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/invoices - Subir una o varias facturas
router.post('/', upload.any(), async (req, res) => {
  try {
    const uploadedFiles = req.files || [];
    if (!uploadedFiles || uploadedFiles.length === 0) {
      return res.status(400).json({ success: false, message: 'No se ha subido ningún archivo' });
    }

    const { quarter, year, notes, section } = req.body;
    if (!quarter || !year) {
      return res.status(400).json({ success: false, message: 'Año y trimestre son obligatorios' });
    }
    const targetSection = (section || 'asesoria').trim().toLowerCase();

    const keyInfo = await getGeminiApiKey();
    const shouldAnalyzeInline = Boolean(keyInfo.key) && uploadedFiles.length <= 2;

    const savedInvoices = [];
    for (const fileItem of uploadedFiles) {
      let base64Data = '';
      let buffer = null;
      try {
        if (fs.existsSync(fileItem.path)) {
          buffer = fs.readFileSync(fileItem.path);
          base64Data = buffer.toString('base64');
        }
      } catch (e) {
        console.error('Error reading uploaded file buffer:', e);
      }

      const invoice = new Invoice({
        filename: fileItem.originalname,
        filepath: `/uploads/invoices/${fileItem.filename}`,
        mimeType: fileItem.mimetype || 'application/octet-stream',
        fileSize: fileItem.size || 0,
        fileData: base64Data,
        quarter: parseInt(quarter),
        year: parseInt(year),
        notes: notes || '',
        section: targetSection,
        uploadedBy: req.user ? req.user.id : null
      });

      if (shouldAnalyzeInline && buffer) {
        try {
          const entries = await extractInvoicesFromBuffer({
            buffer,
            filename: invoice.filename,
            mimeType: invoice.mimeType,
            apiKey: keyInfo.key
          });
          invoice.extractedInvoices = entries;
          invoice.analysisStatus = 'analyzed';
          invoice.analysisError = '';
          invoice.analyzedAt = new Date();
        } catch (aiErr) {
          invoice.analysisStatus = 'error';
          invoice.analysisError = aiErr.message;
        }
      }

      const saved = await invoice.save();
      const savedObj = saved.toObject();
      delete savedObj.fileData;
      savedInvoices.push(savedObj);
    }

    res.status(201).json({
      success: true,
      count: savedInvoices.length,
      aiConfigured: Boolean(keyInfo.key),
      analyzedInline: shouldAnalyzeInline,
      data: savedInvoices,
      message: `Se han subido y procesado ${savedInvoices.length} facturas correctamente`
    });
  } catch (err) {
    console.error('Error POST /api/invoices:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/invoices/:id/analyze - Analizar/extraer datos contables de una factura existente
router.post('/:id/analyze', async (req, res) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Factura no encontrada' });
    }

    try {
      await analyzeAndSaveInvoice(invoice);
      const updated = invoice.toObject();
      delete updated.fileData;
      return res.json({
        success: true,
        data: updated,
        message: `Extraídas ${updated.extractedInvoices.length} factura(s) de ${updated.filename}`
      });
    } catch (aiErr) {
      if (aiErr.message === 'NO_API_KEY') {
        return res.status(400).json({
          success: false,
          code: 'NO_API_KEY',
          message: 'Falta configurar la clave API de Gemini para lectura automática.'
        });
      }
      invoice.analysisStatus = 'error';
      invoice.analysisError = aiErr.message;
      await invoice.save();

      const updated = invoice.toObject();
      delete updated.fileData;
      return res.status(422).json({
        success: false,
        data: updated,
        message: aiErr.message
      });
    }
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/invoices/:id/entries - Guardar/editar filas contables extraídas manualmente
router.put('/:id/entries', async (req, res) => {
  try {
    const invoice = await Invoice.findById(req.params.id).select('-fileData');
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Factura no encontrada' });
    }

    const rawEntries = Array.isArray(req.body?.extractedInvoices) ? req.body.extractedInvoices : [];
    invoice.extractedInvoices = rawEntries.map((item) => ({
      invoiceNumber: String(item.invoiceNumber || '').trim(),
      invoiceDate: String(item.invoiceDate || '').trim(),
      supplierName: String(item.supplierName || '').trim(),
      supplierNif: String(item.supplierNif || '').trim().toUpperCase(),
      concept: String(item.concept || '').trim(),
      taxBase: Math.round((Number(item.taxBase) || 0) * 100) / 100,
      vatRate: Math.round((Number(item.vatRate) || 0) * 100) / 100,
      vatAmount: Math.round((Number(item.vatAmount) || 0) * 100) / 100,
      totalAmount: Math.round((Number(item.totalAmount) || 0) * 100) / 100
    }));

    if (typeof req.body?.notes === 'string') {
      invoice.notes = req.body.notes;
    }

    if (invoice.extractedInvoices.length > 0) {
      invoice.analysisStatus = 'analyzed';
      invoice.analysisError = '';
      if (!invoice.analyzedAt) invoice.analyzedAt = new Date();
    } else {
      invoice.analysisStatus = 'pending';
    }

    await invoice.save();
    res.json({
      success: true,
      data: invoice,
      message: 'Datos de factura guardados correctamente'
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/invoices/:id/file - Ver/Descargar archivo de factura (Servicio robusto)
router.get('/:id/file', async (req, res) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) {
      return res.status(404).send('Factura no encontrada');
    }

    const isDownload = req.query.download === 'true';
    const disposition = isDownload ? 'attachment' : 'inline';

    // 1. Probar ubicaciones físicas en disco
    const possiblePaths = [
      path.join(__dirname, '../..', invoice.filepath),
      path.join(process.cwd(), invoice.filepath),
      path.join(process.cwd(), 'backend', invoice.filepath),
      path.join(__dirname, '../../uploads/invoices', path.basename(invoice.filepath))
    ];

    const diskPath = possiblePaths.find(p => fs.existsSync(p));
    if (diskPath) {
      res.setHeader('Content-Disposition', `${disposition}; filename="${encodeURIComponent(invoice.filename)}"`);
      return res.sendFile(path.resolve(diskPath));
    }

    // 2. Si el disco fue reiniciado por Render, servir desde MongoDB Base64
    if (invoice.fileData) {
      const fileBuffer = Buffer.from(invoice.fileData, 'base64');
      const ext = path.extname(invoice.filename).toLowerCase();
      const mimeMap = {
        '.pdf': 'application/pdf',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.heic': 'image/heic',
        '.heif': 'image/heif',
        '.xls': 'application/vnd.ms-excel',
        '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '.csv': 'text/csv',
      };
      const contentType = mimeMap[ext] || invoice.mimeType || 'application/octet-stream';

      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `${disposition}; filename="${encodeURIComponent(invoice.filename)}"`);
      return res.send(fileBuffer);
    }

    // Fallback amigable si el archivo antiguo fue efímero antes de esta actualización
    res.status(404).send(`
      <html>
        <body style="font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; background: #f8fafc; color: #334155;">
          <div style="text-align: center; max-width: 500px; padding: 30px; background: white; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1);">
            <h2 style="color: #e11d48; margin-top: 0;">Factura de sesión anterior</h2>
            <p>Este archivo fue subido en una sesión antigua en el almacenamiento temporal de Render.</p>
            <p><strong>A partir de ahora, todas las facturas subidas se guardan permanentemente en la nube.</strong> Por favor vuelve a subir esta factura.</p>
          </div>
        </body>
      </html>
    `);
  } catch (err) {
    console.error('Error GET /api/invoices/:id/file:', err);
    res.status(500).send('Error interno del servidor al procesar archivo');
  }
});

// DELETE /api/invoices/:id - Eliminar factura
router.delete('/:id', async (req, res) => {
  try {
    const invoice = await Invoice.findById(req.id || req.params.id);
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Factura no encontrada' });
    }

    // Intentar eliminar el archivo físico si existe
    const absolutePath = path.join(__dirname, '../..', invoice.filepath);
    if (fs.existsSync(absolutePath)) {
      try {
        fs.unlinkSync(absolutePath);
      } catch (err) {
        console.error('Error deleting physical file:', err.message);
      }
    }

    await Invoice.findByIdAndDelete(invoice._id);
    res.json({ success: true, message: 'Factura eliminada correctamente' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
