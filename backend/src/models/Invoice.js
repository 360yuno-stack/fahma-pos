const mongoose = require('mongoose');

const extractedInvoiceEntrySchema = new mongoose.Schema({
  invoiceNumber: { type: String, default: '' },
  invoiceDate: { type: String, default: '' },
  supplierName: { type: String, default: '' },
  supplierNif: { type: String, default: '' },
  concept: { type: String, default: '' },
  taxBase: { type: Number, default: 0 },
  vatRate: { type: Number, default: 0 },
  vatAmount: { type: Number, default: 0 },
  totalAmount: { type: Number, default: 0 }
}, { _id: true });

const invoiceSchema = new mongoose.Schema({
  filename: {
    type: String,
    required: true
  },
  filepath: {
    type: String,
    required: true
  },
  quarter: {
    type: Number,
    required: true,
    min: 1,
    max: 4
  },
  year: {
    type: Number,
    required: true
  },
  notes: {
    type: String,
    default: ''
  },
  section: {
    type: String,
    default: 'asesoria',
    index: true
  },
  mimeType: {
    type: String,
    default: ''
  },
  fileSize: {
    type: Number,
    default: 0
  },
  fileData: {
    type: String,
    default: ''
  },
  extractedInvoices: {
    type: [extractedInvoiceEntrySchema],
    default: []
  },
  analysisStatus: {
    type: String,
    enum: ['pending', 'analyzed', 'error'],
    default: 'pending'
  },
  analysisError: {
    type: String,
    default: ''
  },
  analyzedAt: {
    type: Date,
    default: null
  },
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true
});

invoiceSchema.index({ createdAt: -1 });
invoiceSchema.index({ section: 1, year: 1, quarter: 1, createdAt: -1 });

module.exports = mongoose.model('Invoice', invoiceSchema);
