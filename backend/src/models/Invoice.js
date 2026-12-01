const mongoose = require('mongoose');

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
