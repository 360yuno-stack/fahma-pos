const axios = require('axios');
const fs = require('fs');
const path = require('path');
const Settings = require('../models/Settings');

const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.8-flash',
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest'
];

let cachedWorkingModel = null;
let cachedModelTime = 0;
const MODEL_CACHE_MS = 5 * 60 * 1000;

const MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif'
};

/**
 * Obtiene la clave API de Gemini desde las variables de entorno o desde Settings en MongoDB.
 */
async function getGeminiApiKey() {
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
    return { key: process.env.GEMINI_API_KEY.trim(), source: 'env' };
  }
  const settings = await Settings.findOne().select('+geminiApiKey');
  if (settings && settings.geminiApiKey && settings.geminiApiKey.trim()) {
    return { key: settings.geminiApiKey.trim(), source: 'settings' };
  }
  return { key: '', source: 'none' };
}

/**
 * Lee el buffer binario del archivo de factura desde disco local o desde el respaldo Base64 en MongoDB.
 */
function resolveInvoiceBuffer(invoice) {
  const possiblePaths = [
    path.join(__dirname, '../..', invoice.filepath || ''),
    path.join(process.cwd(), invoice.filepath || ''),
    path.join(process.cwd(), 'backend', invoice.filepath || ''),
    path.join(__dirname, '../../uploads/invoices', path.basename(invoice.filepath || ''))
  ];

  const diskPath = possiblePaths.find(p => p && fs.existsSync(p) && fs.statSync(p).isFile());
  if (diskPath) {
    return fs.readFileSync(diskPath);
  }
  if (invoice.fileData) {
    return Buffer.from(invoice.fileData, 'base64');
  }
  return null;
}

function round2(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function cleanText(val) {
  return String(val || '')
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeInvoiceDate(rawDate) {
  const s = cleanText(rawDate);
  const dmy = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (dmy) {
    const [, d, m, y] = dmy;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  return s;
}

function normalizeEntry(raw) {
  const taxBase = round2(raw?.taxBase);
  const vatRate = round2(raw?.vatRate);
  let vatAmount = round2(raw?.vatAmount);
  let totalAmount = round2(raw?.totalAmount);

  // Completar importe faltante si es coherente
  if (!vatAmount && taxBase && vatRate) {
    vatAmount = round2((taxBase * vatRate) / 100);
  }
  if (!totalAmount && (taxBase || vatAmount)) {
    totalAmount = round2(taxBase + vatAmount);
  }

  return {
    invoiceNumber: cleanText(raw?.invoiceNumber),
    invoiceDate: normalizeInvoiceDate(raw?.invoiceDate),
    supplierName: cleanText(raw?.supplierName),
    supplierNif: cleanText(raw?.supplierNif).toUpperCase(),
    concept: cleanText(raw?.concept),
    taxBase,
    vatRate,
    vatAmount,
    totalAmount
  };
}

/**
 * Extrae una o múltiples facturas individuales desde un PDF o imagen usando Gemini Vision.
 */
async function extractInvoicesFromBuffer({ buffer, filename, mimeType, apiKey }) {
  const ext = path.extname(filename || '').toLowerCase();
  const resolvedMime = MIME_BY_EXT[ext] || (mimeType && mimeType.startsWith('image/') ? mimeType : '');

  if (!resolvedMime) {
    throw new Error(`El formato ${ext || mimeType} no es compatible con lectura automática (solo PDF o imágenes).`);
  }

  if (!buffer || buffer.length === 0) {
    throw new Error('No se pudo leer el contenido binario del archivo.');
  }

  // Límite inline de Gemini API (20 MB codificado ~15 MB binario)
  if (buffer.length > 18 * 1024 * 1024) {
    throw new Error('El archivo supera el límite de 18 MB para lectura automática.');
  }

  const prompt = [
    'Analiza este documento contable (imagen o PDF) y extrae TODAS las facturas o tickets individuales que aparezcan en él.',
    'Si el PDF contiene varias facturas en distintas páginas o varias facturas en la misma hoja, devuelve un elemento en el array por cada factura distinta.',
    'Reglas importantes para facturas de España:',
    '- El PROVEEDOR (supplierName / supplierNif) es quien EMITE la factura, NO el cliente receptor (si aparece EL FOGÓN DEL ÁGUILA o NIF B01954858, ese es el receptor, nunca el proveedor).',
    '- invoiceDate: devuelve la fecha de emisión de la factura en formato YYYY-MM-DD (ej. 2026-11-15). Si no está clara, cadena vacía.',
    '- invoiceNumber: número o serie de factura exacto.',
    '- taxBase: Base Imponible total en euros (número). Si hay varios tipos de IVA en una misma factura, suma las bases imponibles.',
    '- vatRate: porcentaje principal de IVA (ej. 21, 10, 4, 0).',
    '- vatAmount: cuota total de IVA en euros (número).',
    '- totalAmount: total final de la factura en euros (número).',
    '- concept: descripción breve y clara de 2 a 6 palabras del concepto principal (ej. "Bebidas y cerveza", "Carne y alimentación", "Suministro eléctrico").',
    'Si algún campo no aparece en el documento, usa cadena vacía "" para textos y 0 para números.'
  ].join('\n');

  const payload = {
    contents: [
      {
        parts: [
          {
            inlineData: {
              mimeType: resolvedMime,
              data: buffer.toString('base64')
            }
          },
          { text: prompt }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          invoices: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                invoiceNumber: { type: 'STRING' },
                invoiceDate: { type: 'STRING' },
                supplierName: { type: 'STRING' },
                supplierNif: { type: 'STRING' },
                concept: { type: 'STRING' },
                taxBase: { type: 'NUMBER' },
                vatRate: { type: 'NUMBER' },
                vatAmount: { type: 'NUMBER' },
                totalAmount: { type: 'NUMBER' }
              },
              required: [
                'invoiceNumber',
                'invoiceDate',
                'supplierName',
                'supplierNif',
                'concept',
                'taxBase',
                'vatRate',
                'vatAmount',
                'totalAmount'
              ]
            }
          }
        },
        required: ['invoices']
      }
    }
  };

  const candidates = [];
  if (cachedWorkingModel && Date.now() - cachedModelTime < MODEL_CACHE_MS) {
    candidates.push(cachedWorkingModel);
  }
  for (const m of GEMINI_MODELS) {
    if (!candidates.includes(m)) candidates.push(m);
  }

  let response = null;
  let lastError = null;

  for (const model of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
      response = await axios.post(url, payload, {
        headers: { 'Content-Type': 'application/json' },
        timeout: 90000
      });
      cachedWorkingModel = model;
      cachedModelTime = Date.now();
      break;
    } catch (err) {
      lastError = err;
      const status = err.response?.status;
      if (cachedWorkingModel === model) {
        cachedWorkingModel = null;
      }
      // Reintentar con el siguiente modelo disponible si está saturado (503/429) o no encontrado (404)
      if ([404, 429, 500, 503].includes(status)) {
        continue;
      }
      throw new Error(err.response?.data?.error?.message || err.message);
    }
  }

  if (!response) {
    throw new Error(lastError?.response?.data?.error?.message || lastError?.message || 'Todos los modelos de Gemini están ocupados en este momento.');
  }

  const text = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('La IA no devolvió datos legibles para este documento.');
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error('Respuesta JSON inválida al analizar la factura.');
  }

  const list = Array.isArray(parsed?.invoices) ? parsed.invoices : [];
  if (list.length === 0) {
    return [normalizeEntry({})];
  }

  return list.map(normalizeEntry);
}

/**
 * Analiza un documento Invoice existente y guarda los datos extraídos.
 */
async function analyzeAndSaveInvoice(invoiceDoc, apiKeyOverride = null) {
  const keyInfo = apiKeyOverride ? { key: apiKeyOverride } : await getGeminiApiKey();
  if (!keyInfo.key) {
    throw new Error('NO_API_KEY');
  }

  const buffer = resolveInvoiceBuffer(invoiceDoc);
  if (!buffer) {
    throw new Error('El archivo no está disponible en disco ni en respaldo Base64.');
  }

  const entries = await extractInvoicesFromBuffer({
    buffer,
    filename: invoiceDoc.filename,
    mimeType: invoiceDoc.mimeType,
    apiKey: keyInfo.key
  });

  invoiceDoc.extractedInvoices = entries;
  invoiceDoc.analysisStatus = 'analyzed';
  invoiceDoc.analysisError = '';
  invoiceDoc.analyzedAt = new Date();
  await invoiceDoc.save();

  return invoiceDoc;
}

module.exports = {
  getGeminiApiKey,
  resolveInvoiceBuffer,
  extractInvoicesFromBuffer,
  analyzeAndSaveInvoice
};
