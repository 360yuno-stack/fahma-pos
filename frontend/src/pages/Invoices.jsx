import { useState, useEffect, useRef } from 'react';
import { invoicesAPI } from '../services/api';
import { useToast } from '../context/ToastContext';
import './Invoices.css';

const EMPTY_ENTRY = {
  invoiceNumber: '',
  invoiceDate: '',
  supplierName: '',
  supplierNif: '',
  concept: '',
  taxBase: 0,
  vatRate: 10,
  vatAmount: 0,
  totalAmount: 0
};

const ANALYZABLE_EXTS = ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'];

export default function Invoices({
  section = 'asesoria',
  title = 'Asesoría Contable',
  subtitle = 'Sube y gestiona las facturas y documentación para tu gestor por trimestre.'
}) {
  const { addToast } = useToast();
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedQuarter, setSelectedQuarter] = useState(Math.floor((new Date().getMonth() + 3) / 3));
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('accounting'); // 'accounting' | 'files'
  const fileInputRef = useRef(null);

  // IA Config & Batch Analysis state
  const [aiConfigured, setAiConfigured] = useState(false);
  const [aiSource, setAiSource] = useState('none');
  const [showAiModal, setShowAiModal] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [savingAiKey, setSavingAiKey] = useState(false);
  const [analyzingProgress, setAnalyzingProgress] = useState(null); // { current, total, filename }
  const [analyzingSingleId, setAnalyzingSingleId] = useState(null);
  const stopBatchRef = useRef(false);

  // Manual Entry Editor modal
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [editingEntries, setEditingEntries] = useState([]);
  const [savingEntries, setSavingEntries] = useState(false);

  const years = [2024, 2025, 2026, 2027, 2028, 2029, 2030];
  const quarters = [
    { value: 1, label: '1º Trimestre (Ene - Mar)' },
    { value: 2, label: '2º Trimestre (Abr - Jun)' },
    { value: 3, label: '3º Trimestre (Jul - Sep)' },
    { value: 4, label: '4º Trimestre (Oct - Dic)' }
  ];

  const fetchAiStatus = async () => {
    try {
      const res = await invoicesAPI.getAiStatus();
      setAiConfigured(Boolean(res.data?.configured));
      setAiSource(res.data?.source || 'none');
    } catch (err) {
      console.error('Error checking AI status:', err);
    }
  };

  const fetchInvoices = async () => {
    try {
      setLoading(true);
      const res = await invoicesAPI.getAll({ year: selectedYear, quarter: selectedQuarter, section });
      setInvoices(res.data?.data || []);
    } catch (err) {
      addToast(err.response?.data?.message || 'Error al cargar las facturas', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAiStatus();
  }, []);

  useEffect(() => {
    setFiles([]);
    setNotes('');
    setSearchQuery('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [section]);

  useEffect(() => {
    fetchInvoices();
  }, [selectedYear, selectedQuarter, section]);

  const isAnalyzableFile = (filename) => {
    const ext = (filename || '').split('.').pop().toLowerCase();
    return ANALYZABLE_EXTS.includes(ext);
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      setFiles(Array.from(e.target.files));
    }
  };

  const runBatchAnalysis = async (targetInvoices) => {
    const candidates = targetInvoices.filter((inv) => isAnalyzableFile(inv.filename));
    if (candidates.length === 0) {
      addToast('No hay archivos PDF o imágenes pendientes para analizar.', 'info');
      return;
    }

    stopBatchRef.current = false;
    let successCount = 0;
    let errorCount = 0;

    for (let i = 0; i < candidates.length; i++) {
      if (stopBatchRef.current) {
        addToast('Análisis detenido por el usuario.', 'warning');
        break;
      }

      const item = candidates[i];
      setAnalyzingProgress({ current: i + 1, total: candidates.length, filename: item.filename });

      try {
        const res = await invoicesAPI.analyze(item._id);
        const updated = res.data?.data;
        if (updated) {
          setInvoices((prev) => prev.map((inv) => (inv._id === updated._id ? updated : inv)));
          successCount++;
        }
      } catch (err) {
        if (err.response?.data?.code === 'NO_API_KEY') {
          addToast('Configura tu clave API de Gemini para activar la lectura automática.', 'warning');
          setShowAiModal(true);
          break;
        }
        errorCount++;
        const updated = err.response?.data?.data;
        if (updated) {
          setInvoices((prev) => prev.map((inv) => (inv._id === updated._id ? updated : inv)));
        }
      }
    }

    setAnalyzingProgress(null);
    if (successCount > 0) {
      addToast(`Lectura completada: ${successCount} archivo(s) analizado(s)${errorCount > 0 ? `, ${errorCount} con error` : ''}.`, 'success');
    } else if (errorCount > 0) {
      addToast(`No se pudieron leer ${errorCount} archivo(s). Revisa el detalle en la pestaña Archivos Subidos.`, 'error');
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (files.length === 0) {
      addToast('Por favor, selecciona al menos un archivo', 'warning');
      return;
    }

    const formData = new FormData();
    files.forEach((f) => {
      formData.append('files', f);
    });
    formData.append('quarter', selectedQuarter);
    formData.append('year', selectedYear);
    formData.append('notes', notes);
    formData.append('section', section);

    setUploading(true);
    try {
      const res = await invoicesAPI.upload(formData);
      const uploadedDocs = res.data?.data || [];
      const msg = res.data?.message || (files.length > 1
        ? `${files.length} facturas subidas correctamente`
        : 'Factura subida correctamente');
      addToast(msg, 'success');
      setFiles([]);
      setNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await fetchInvoices();

      // Si se subieron >2 archivos y la IA está configurada, iniciar análisis automático por lotes
      if (res.data?.aiConfigured && !res.data?.analyzedInline && uploadedDocs.length > 0) {
        runBatchAnalysis(uploadedDocs);
      }
    } catch (err) {
      addToast(err.response?.data?.message || 'Error al subir las facturas', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleAnalyzeSingle = async (invoice) => {
    if (!aiConfigured) {
      setShowAiModal(true);
      addToast('Primero configura tu clave API de Gemini.', 'warning');
      return;
    }
    try {
      setAnalyzingSingleId(invoice._id);
      const res = await invoicesAPI.analyze(invoice._id);
      const updated = res.data?.data;
      if (updated) {
        setInvoices((prev) => prev.map((inv) => (inv._id === updated._id ? updated : inv)));
      }
      addToast(res.data?.message || 'Factura analizada correctamente', 'success');
    } catch (err) {
      const updated = err.response?.data?.data;
      if (updated) {
        setInvoices((prev) => prev.map((inv) => (inv._id === updated._id ? updated : inv)));
      }
      if (err.response?.data?.code === 'NO_API_KEY') {
        setShowAiModal(true);
      }
      addToast(err.response?.data?.message || 'Error al analizar la factura', 'error');
    } finally {
      setAnalyzingSingleId(null);
    }
  };

  const handleSaveAiKey = async (e) => {
    e.preventDefault();
    try {
      setSavingAiKey(true);
      const res = await invoicesAPI.saveAiConfig({ geminiApiKey: geminiKeyInput.trim() });
      addToast(res.data?.message || 'Configuración de IA guardada', 'success');
      setAiConfigured(Boolean(res.data?.configured));
      setAiSource(res.data?.configured ? 'settings' : 'none');
      setGeminiKeyInput('');
      setShowAiModal(false);
    } catch (err) {
      addToast(err.response?.data?.message || 'No se pudo validar la clave API', 'error');
    } finally {
      setSavingAiKey(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('¿Estás seguro de que quieres eliminar esta factura?')) return;
    try {
      await invoicesAPI.delete(id);
      addToast('Factura eliminada correctamente', 'success');
      setInvoices((prev) => prev.filter((inv) => inv._id !== id));
    } catch (err) {
      addToast(err.response?.data?.message || 'Error al eliminar la factura', 'error');
    }
  };

  const openEditModal = (invoice) => {
    setEditingInvoice(invoice);
    const existing = Array.isArray(invoice.extractedInvoices) && invoice.extractedInvoices.length > 0
      ? invoice.extractedInvoices.map((e) => ({ ...EMPTY_ENTRY, ...e }))
      : [{ ...EMPTY_ENTRY, concept: invoice.notes || '' }];
    setEditingEntries(existing);
  };

  const handleEntryChange = (idx, field, value) => {
    setEditingEntries((prev) => prev.map((entry, i) => {
      if (i !== idx) return entry;
      const updated = { ...entry, [field]: value };
      if (field === 'taxBase' || field === 'vatRate') {
        const base = Number(field === 'taxBase' ? value : updated.taxBase) || 0;
        const rate = Number(field === 'vatRate' ? value : updated.vatRate) || 0;
        const vat = Math.round(base * rate) / 100;
        updated.vatAmount = Math.round(vat * 100) / 100;
        updated.totalAmount = Math.round((base + updated.vatAmount) * 100) / 100;
      } else if (field === 'vatAmount') {
        const base = Number(updated.taxBase) || 0;
        const vat = Number(value) || 0;
        updated.totalAmount = Math.round((base + vat) * 100) / 100;
      }
      return updated;
    }));
  };

  const handleSaveEntries = async (e) => {
    e.preventDefault();
    if (!editingInvoice) return;
    try {
      setSavingEntries(true);
      const res = await invoicesAPI.updateEntries(editingInvoice._id, {
        extractedInvoices: editingEntries
      });
      const updated = res.data?.data;
      if (updated) {
        setInvoices((prev) => prev.map((inv) => (inv._id === updated._id ? updated : inv)));
      }
      addToast('Datos contables guardados correctamente', 'success');
      setEditingInvoice(null);
      setEditingEntries([]);
    } catch (err) {
      addToast(err.response?.data?.message || 'Error al guardar los datos', 'error');
    } finally {
      setSavingEntries(false);
    }
  };

  const getInvoiceFileUrl = (invoiceId, download = false) => {
    const envUrl = import.meta.env.VITE_API_URL;
    const baseUrl = envUrl ? envUrl.replace(/\/api\/?$/, '') : `http://${window.location.hostname}:5000`;
    return `${baseUrl}/api/invoices/${invoiceId}/file${download ? '?download=true' : ''}`;
  };

  const getFileIcon = (filename) => {
    const ext = (filename || '').split('.').pop().toLowerCase();
    if (ext === 'pdf') return 'mdi-file-pdf-box text-danger';
    if (['xls', 'xlsx', 'csv'].includes(ext)) return 'mdi-file-excel-box text-success';
    if (['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'].includes(ext)) return 'mdi-file-image-outline text-warning';
    return 'mdi-file-document-outline text-primary';
  };

  const getFileExt = (filename) => {
    const parts = (filename || '').split('.');
    return parts.length > 1 ? parts.pop().toUpperCase() : 'ARCHIVO';
  };

  const formatMoney = (val) => `${(Number(val) || 0).toFixed(2)} €`;

  const formatDateDisplay = (dateStr) => {
    if (!dateStr) return '—';
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [y, m, d] = dateStr.split('-');
      return `${d}/${m}/${y}`;
    }
    return dateStr;
  };

  // Aplanar todas las facturas extraídas de los archivos para la Tabla Contable
  const accountingRows = [];
  invoices.forEach((inv) => {
    if (Array.isArray(inv.extractedInvoices) && inv.extractedInvoices.length > 0) {
      inv.extractedInvoices.forEach((entry, entryIdx) => {
        accountingRows.push({
          rowKey: `${inv._id}_${entry._id || entryIdx}`,
          invoiceDoc: inv,
          ...entry
        });
      });
    }
  });

  const q = searchQuery.trim().toLowerCase();

  const filteredAccountingRows = accountingRows.filter((row) => {
    if (!q) return true;
    return (
      (row.invoiceNumber || '').toLowerCase().includes(q) ||
      (row.supplierName || '').toLowerCase().includes(q) ||
      (row.supplierNif || '').toLowerCase().includes(q) ||
      (row.concept || '').toLowerCase().includes(q) ||
      (row.invoiceDate || '').toLowerCase().includes(q) ||
      (row.invoiceDoc?.filename || '').toLowerCase().includes(q)
    );
  });

  const filteredFiles = invoices.filter((inv) => {
    if (!q) return true;
    return (
      (inv.filename || '').toLowerCase().includes(q) ||
      (inv.notes || '').toLowerCase().includes(q)
    );
  });

  const pendingFiles = invoices.filter(
    (inv) => isAnalyzableFile(inv.filename) && inv.analysisStatus !== 'analyzed'
  );

  const totals = filteredAccountingRows.reduce(
    (acc, r) => ({
      taxBase: acc.taxBase + (Number(r.taxBase) || 0),
      vatAmount: acc.vatAmount + (Number(r.vatAmount) || 0),
      totalAmount: acc.totalAmount + (Number(r.totalAmount) || 0)
    }),
    { taxBase: 0, vatAmount: 0, totalAmount: 0 }
  );

  const handleExportAccountingCSV = () => {
    if (filteredAccountingRows.length === 0) {
      addToast('No hay datos contables extraídos para exportar en este trimestre. Analiza las facturas primero.', 'warning');
      return;
    }

    let csvContent = '\uFEFF'; // BOM UTF-8 para Excel español
    csvContent += `N;Seccion;Ano;Trimestre;N Factura;Fecha Factura;Proveedor;NIF / CIF;Concepto;Base Imponible;IVA %;Cuota IVA;Total Factura;Archivo Origen\n`;

    const esc = (val) => `"${String(val || '').replace(/"/g, '""').replace(/[\r\n]+/g, ' ')}"`;
    const numEs = (val) => (Number(val) || 0).toFixed(2).replace('.', ',');

    filteredAccountingRows.forEach((row, idx) => {
      csvContent += [
        idx + 1,
        esc(title),
        row.invoiceDoc?.year || selectedYear,
        `T${row.invoiceDoc?.quarter || selectedQuarter}`,
        esc(row.invoiceNumber || ''),
        esc(formatDateDisplay(row.invoiceDate)),
        esc(row.supplierName || ''),
        esc(row.supplierNif || ''),
        esc(row.concept || ''),
        numEs(row.taxBase),
        numEs(row.vatRate),
        numEs(row.vatAmount),
        numEs(row.totalAmount),
        esc(row.invoiceDoc?.filename || '')
      ].join(';') + '\n';
    });

    csvContent += [
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      'TOTALES',
      numEs(totals.taxBase),
      '',
      numEs(totals.vatAmount),
      numEs(totals.totalAmount),
      ''
    ].join(';') + '\n';

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `contabilidad_${section}_${selectedYear}_T${selectedQuarter}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addToast(`Excel contable exportado (${filteredAccountingRows.length} facturas)`, 'success');
  };

  const handlePrintAccountingTable = () => {
    if (filteredAccountingRows.length === 0) {
      addToast('No hay datos contables para imprimir en este trimestre.', 'warning');
      return;
    }

    const win = window.open('', '_blank', 'width=1100,height=750');
    const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const rowsHtml = filteredAccountingRows.map((row, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${escHtml(row.invoiceNumber || '—')}</strong></td>
        <td>${escHtml(formatDateDisplay(row.invoiceDate))}</td>
        <td>${escHtml(row.supplierName || '—')}</td>
        <td>${escHtml(row.supplierNif || '—')}</td>
        <td>${escHtml(row.concept || '—')}</td>
        <td style="text-align:right;">${formatMoney(row.taxBase)}</td>
        <td style="text-align:right;">${(Number(row.vatRate) || 0)}%</td>
        <td style="text-align:right;">${formatMoney(row.vatAmount)}</td>
        <td style="text-align:right;"><strong>${formatMoney(row.totalAmount)}</strong></td>
      </tr>
    `).join('');

    win.document.write(`
      <html>
        <head>
          <title>Libro de Facturas - ${escHtml(title)} (T${selectedQuarter} ${selectedYear})</title>
          <style>
            @page { size: landscape; margin: 15mm; }
            body { font-family: Arial, sans-serif; color: #1e293b; font-size: 12px; }
            h1 { margin: 0 0 4px 0; font-size: 18px; }
            p { margin: 0 0 14px 0; color: #64748b; }
            table { width: 100%; border-collapse: collapse; }
            th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
            th { background: #f1f5f9; font-weight: bold; }
            tfoot td { background: #e2e8f0; font-weight: bold; }
          </style>
        </head>
        <body onload="window.print();">
          <h1>Relación de Facturas - ${escHtml(title)}</h1>
          <p>Período: ${selectedQuarter}º Trimestre ${selectedYear} | Total facturas contabilizadas: ${filteredAccountingRows.length}</p>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Nº Factura</th>
                <th>Fecha</th>
                <th>Proveedor</th>
                <th>NIF / CIF</th>
                <th>Concepto</th>
                <th style="text-align:right;">Base Imp.</th>
                <th style="text-align:right;">% IVA</th>
                <th style="text-align:right;">Cuota IVA</th>
                <th style="text-align:right;">Total</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
            <tfoot>
              <tr>
                <td colspan="6" style="text-align:right;">TOTALES DEL TRIMESTRE:</td>
                <td style="text-align:right;">${formatMoney(totals.taxBase)}</td>
                <td></td>
                <td style="text-align:right;">${formatMoney(totals.vatAmount)}</td>
                <td style="text-align:right;">${formatMoney(totals.totalAmount)}</td>
              </tr>
            </tfoot>
          </table>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
  };

  return (
    <div className="invoices-page">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 className="page-title">{title}</h1>
          <p className="page-subtitle">{subtitle}</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            type="button"
            className={`btn btn-sm ${aiConfigured ? 'btn-secondary' : 'btn-primary'}`}
            onClick={() => setShowAiModal(true)}
            title="Configurar lectura automática con IA (Gemini)"
          >
            <span className={`mdi ${aiConfigured ? 'mdi-auto-fix' : 'mdi-key-variant'}`} style={{ marginRight: '6px' }}></span>
            {aiConfigured ? 'IA Activa (Configurar)' : 'Activar Lectura IA'}
          </button>
        </div>
      </div>

      <div className="invoices-grid">
        {/* Panel Izquierdo: Filtro y Carga */}
        <div className="invoices-card upload-section">
          <h2>Subir Nueva Factura</h2>
          <form onSubmit={handleUpload}>
            <div className="form-group">
              <label>Año Fiscal</label>
              <select value={selectedYear} onChange={(e) => setSelectedYear(Number(e.target.value))}>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>

            <div className="form-group">
              <label>Trimestre</label>
              <select value={selectedQuarter} onChange={(e) => setSelectedQuarter(Number(e.target.value))}>
                {quarters.map((qItem) => <option key={qItem.value} value={qItem.value}>{qItem.label}</option>)}
              </select>
            </div>

            <div className="form-group file-input-group">
              <label className="file-drop-zone">
                <span className="mdi mdi-cloud-upload-outline upload-icon"></span>
                <span className="upload-text">
                  {files.length === 0 ? (
                    'Arrastra o haz clic para seleccionar archivos e imágenes (puedes seleccionar varias a la vez)'
                  ) : files.length === 1 ? (
                    files[0].name
                  ) : (
                    `📄 ${files.length} archivos seleccionados`
                  )}
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  onChange={handleFileChange}
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.heif,.xlsx,.xls,.csv,.doc,.docx"
                />
              </label>
              {files.length > 0 && (
                <div className="selected-files-list" style={{ marginTop: '10px', fontSize: '0.85rem' }}>
                  <strong>Archivos seleccionados ({files.length}):</strong>
                  <ul style={{ margin: '4px 0 0 18px', padding: 0, maxHeight: '120px', overflowY: 'auto' }}>
                    {files.map((f, idx) => (
                      <li key={idx}>
                        {f.name} <span style={{ opacity: 0.7 }}>({(f.size / 1024).toFixed(1)} KB)</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="form-group">
              <label>Notas / Descripción (Opcional)</label>
              <input
                type="text"
                placeholder="Ej: Factura Proveedor Bebidas, Alquiler local..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <button type="submit" className="btn btn-primary w-full" disabled={uploading}>
              {uploading ? (
                <>
                  <span className="spinner-border" /> Subiendo {files.length} {files.length === 1 ? 'archivo' : 'archivos'}...
                </>
              ) : (
                files.length > 1 ? `Subir ${files.length} Facturas a la Nube` : 'Subir a la Nube'
              )}
            </button>

            <div className="ai-hint-box">
              <span className={`mdi ${aiConfigured ? 'mdi-check-circle-outline text-success' : 'mdi-information-outline'}`}></span>
              <span>
                {aiConfigured
                  ? 'Lectura automática activa: al subir PDFs o fotos se extraerán los datos para la tabla contable.'
                  : 'Activa la lectura automática con IA (arriba) para extraer nº de factura, proveedor, NIF, base e IVA automáticamente.'}
              </span>
            </div>
          </form>
        </div>

        {/* Panel Derecho: Tabla Contable y Archivos */}
        <div className="invoices-card list-section">
          {/* Pestañas */}
          <div className="invoices-tabs">
            <button
              type="button"
              className={`invoice-tab-btn ${activeTab === 'accounting' ? 'active' : ''}`}
              onClick={() => setActiveTab('accounting')}
            >
              <span className="mdi mdi-table-large"></span>
              Tabla Contable (Gestora)
              <span className="tab-count">{accountingRows.length}</span>
            </button>
            <button
              type="button"
              className={`invoice-tab-btn ${activeTab === 'files' ? 'active' : ''}`}
              onClick={() => setActiveTab('files')}
            >
              <span className="mdi mdi-file-multiple-outline"></span>
              Archivos Subidos
              <span className="tab-count">{invoices.length}</span>
            </button>
          </div>

          {/* Barra de progreso si está analizando */}
          {analyzingProgress && (
            <div className="ai-progress-banner">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span>
                  <span className="spinner-border" />
                  <strong>Leyendo facturas con IA:</strong> {analyzingProgress.current} de {analyzingProgress.total} ({analyzingProgress.filename})
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => { stopBatchRef.current = true; }}
                >
                  Detener
                </button>
              </div>
              <div className="ai-progress-track">
                <div
                  className="ai-progress-fill"
                  style={{ width: `${Math.round((analyzingProgress.current / analyzingProgress.total) * 100)}%` }}
                />
              </div>
            </div>
          )}

          {/* Banner de archivos pendientes */}
          {!loading && pendingFiles.length > 0 && !analyzingProgress && (
            <div className="ai-pending-banner">
              <div>
                <strong>{pendingFiles.length} documento(s)</strong> en este trimestre aún no tienen sus datos contables extraídos.
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {aiConfigured ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => runBatchAnalysis(pendingFiles)}
                  >
                    <span className="mdi mdi-auto-fix" style={{ marginRight: '6px' }}></span>
                    Extraer Datos con IA ({pendingFiles.length})
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setShowAiModal(true)}
                  >
                    <span className="mdi mdi-key-variant" style={{ marginRight: '6px' }}></span>
                    Activar IA para Extraer ({pendingFiles.length})
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Cabecera y controles de la tabla */}
          <div className="list-header">
            <div>
              <h2>
                {activeTab === 'accounting'
                  ? `Tabla Contable · ${selectedQuarter}º Trimestre ${selectedYear} (${filteredAccountingRows.length})`
                  : `Archivos · ${selectedQuarter}º Trimestre ${selectedYear} (${filteredFiles.length})`}
              </h2>
            </div>
            <div className="list-actions">
              <input
                type="text"
                className="invoice-search-input"
                placeholder={activeTab === 'accounting' ? 'Buscar nº factura, proveedor, NIF...' : 'Buscar archivo o nota...'}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {activeTab === 'accounting' && (
                <>
                  <button className="btn btn-primary btn-sm" onClick={handleExportAccountingCSV} title="Descargar tabla contable en Excel / CSV">
                    <span className="mdi mdi-file-excel-outline"></span> Exportar Excel
                  </button>
                  <button className="btn btn-secondary btn-sm" onClick={handlePrintAccountingTable} title="Imprimir tabla contable">
                    <span className="mdi mdi-printer-outline"></span> Imprimir
                  </button>
                </>
              )}
              <button className="btn btn-secondary btn-sm" onClick={fetchInvoices}>
                <span className="mdi mdi-refresh"></span> Actualizar
              </button>
            </div>
          </div>

          {/* Resumen Totales en Tabla Contable */}
          {activeTab === 'accounting' && filteredAccountingRows.length > 0 && (
            <div className="accounting-summary-grid">
              <div className="summary-stat">
                <span className="stat-label">Facturas</span>
                <strong className="stat-value">{filteredAccountingRows.length}</strong>
              </div>
              <div className="summary-stat">
                <span className="stat-label">Base Imponible</span>
                <strong className="stat-value">{formatMoney(totals.taxBase)}</strong>
              </div>
              <div className="summary-stat">
                <span className="stat-label">Cuota IVA</span>
                <strong className="stat-value">{formatMoney(totals.vatAmount)}</strong>
              </div>
              <div className="summary-stat highlight">
                <span className="stat-label">Total Trimestre</span>
                <strong className="stat-value">{formatMoney(totals.totalAmount)}</strong>
              </div>
            </div>
          )}

          {loading ? (
            <div className="loading-container">
              <div className="spinner" />
              <p>Cargando facturas...</p>
            </div>
          ) : activeTab === 'accounting' ? (
            filteredAccountingRows.length === 0 ? (
              <div className="empty-state">
                <span className="mdi mdi-table-search empty-icon"></span>
                <p>
                  {invoices.length === 0
                    ? 'No hay facturas subidas en este trimestre.'
                    : 'Aún no hay filas en la tabla contable para este trimestre. Pulsa "Extraer Datos con IA" arriba o edita los archivos en la pestaña "Archivos Subidos".'}
                </p>
              </div>
            ) : (
              <div className="table-responsive">
                <table className="invoices-table accounting-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Nº Factura</th>
                      <th>Fecha</th>
                      <th>Proveedor</th>
                      <th>NIF / CIF</th>
                      <th>Concepto</th>
                      <th className="text-right">Base Imp.</th>
                      <th className="text-right">% IVA</th>
                      <th className="text-right">Cuota IVA</th>
                      <th className="text-right">Total</th>
                      <th className="text-right">Archivo / Editar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAccountingRows.map((row, idx) => (
                      <tr key={row.rowKey}>
                        <td className="invoice-index-cell">{idx + 1}</td>
                        <td>
                          <strong style={{ color: '#fff' }}>{row.invoiceNumber || 'Sin nº'}</strong>
                        </td>
                        <td style={{ whiteSpace: 'nowrap', color: '#cbd5e1' }}>
                          {formatDateDisplay(row.invoiceDate)}
                        </td>
                        <td style={{ color: '#e2e8f0', minWidth: '140px' }}>
                          {row.supplierName || '—'}
                        </td>
                        <td style={{ whiteSpace: 'nowrap', color: '#94a3b8' }}>
                          {row.supplierNif || '—'}
                        </td>
                        <td className="invoice-notes" title={row.invoiceDoc?.filename}>
                          {row.concept || '—'}
                        </td>
                        <td className="text-right" style={{ whiteSpace: 'nowrap' }}>
                          {formatMoney(row.taxBase)}
                        </td>
                        <td className="text-right" style={{ whiteSpace: 'nowrap', color: '#94a3b8' }}>
                          {Number(row.vatRate) || 0}%
                        </td>
                        <td className="text-right" style={{ whiteSpace: 'nowrap' }}>
                          {formatMoney(row.vatAmount)}
                        </td>
                        <td className="text-right" style={{ whiteSpace: 'nowrap', color: '#10b981', fontWeight: '600' }}>
                          {formatMoney(row.totalAmount)}
                        </td>
                        <td className="text-right">
                          <div className="action-buttons">
                            <button
                              type="button"
                              onClick={() => openEditModal(row.invoiceDoc)}
                              className="btn btn-icon btn-outline-primary"
                              title="Editar datos de esta factura"
                            >
                              <span className="mdi mdi-pencil-outline"></span>
                            </button>
                            <a
                              href={getInvoiceFileUrl(row.invoiceDoc._id, false)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-icon btn-outline-primary"
                              title={`Ver archivo original: ${row.invoiceDoc.filename}`}
                            >
                              <span className="mdi mdi-eye-outline"></span>
                            </a>
                            <a
                              href={getInvoiceFileUrl(row.invoiceDoc._id, true)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-icon btn-outline-success"
                              title="Descargar archivo original"
                            >
                              <span className="mdi mdi-download"></span>
                            </a>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="accounting-totals-row">
                      <td colSpan="6" className="text-right"><strong>TOTALES ({filteredAccountingRows.length} facturas):</strong></td>
                      <td className="text-right"><strong>{formatMoney(totals.taxBase)}</strong></td>
                      <td></td>
                      <td className="text-right"><strong>{formatMoney(totals.vatAmount)}</strong></td>
                      <td className="text-right"><strong style={{ color: '#10b981' }}>{formatMoney(totals.totalAmount)}</strong></td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )
          ) : filteredFiles.length === 0 ? (
            <div className="empty-state">
              <span className="mdi mdi-file-outline empty-icon"></span>
              <p>{invoices.length === 0 ? 'No hay facturas subidas en este trimestre.' : 'No hay archivos que coincidan con la búsqueda.'}</p>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="invoices-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Documento</th>
                    <th>Estado IA</th>
                    <th>Notas</th>
                    <th>Fecha de Subida</th>
                    <th className="text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFiles.map((invoice, idx) => {
                    const entryCount = Array.isArray(invoice.extractedInvoices) ? invoice.extractedInvoices.length : 0;
                    const isAnalyzingThis = analyzingSingleId === invoice._id;
                    return (
                      <tr key={invoice._id}>
                        <td className="invoice-index-cell">{idx + 1}</td>
                        <td className="invoice-file-cell">
                          <span className={`mdi ${getFileIcon(invoice.filename)} file-type-icon`}></span>
                          <div className="file-info">
                            <span className="file-name" title={invoice.filename}>{invoice.filename}</span>
                            <span className="file-meta-badge">{getFileExt(invoice.filename)} · T{invoice.quarter || selectedQuarter} {invoice.year || selectedYear}</span>
                          </div>
                        </td>
                        <td>
                          {invoice.analysisStatus === 'analyzed' ? (
                            <span className="status-pill analyzed">
                              Analizada ({entryCount})
                            </span>
                          ) : invoice.analysisStatus === 'error' ? (
                            <span className="status-pill error" title={invoice.analysisError || 'Error al analizar'}>
                              Error
                            </span>
                          ) : (
                            <span className="status-pill pending">Pendiente</span>
                          )}
                        </td>
                        <td>
                          <span className="invoice-notes">{invoice.notes || '—'}</span>
                        </td>
                        <td className="invoice-date-cell">
                          {new Date(invoice.createdAt).toLocaleDateString()} {new Date(invoice.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td className="text-right">
                          <div className="action-buttons">
                            {isAnalyzableFile(invoice.filename) && (
                              <button
                                type="button"
                                onClick={() => handleAnalyzeSingle(invoice)}
                                disabled={isAnalyzingThis || Boolean(analyzingProgress)}
                                className="btn btn-icon btn-outline-primary"
                                title="Leer/Re-analizar con IA"
                              >
                                <span className={`mdi ${isAnalyzingThis ? 'mdi-loading mdi-spin' : 'mdi-auto-fix'}`}></span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(invoice)}
                              className="btn btn-icon btn-outline-primary"
                              title="Editar o añadir datos manualmente"
                            >
                              <span className="mdi mdi-pencil-outline"></span>
                            </button>
                            <a
                              href={getInvoiceFileUrl(invoice._id, false)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-icon btn-outline-primary"
                              title="Ver Factura"
                            >
                              <span className="mdi mdi-eye-outline"></span>
                            </a>
                            <a
                              href={getInvoiceFileUrl(invoice._id, true)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-icon btn-outline-success"
                              title="Descargar Factura"
                            >
                              <span className="mdi mdi-download"></span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleDelete(invoice._id)}
                              className="btn btn-icon btn-outline-danger"
                              title="Eliminar Factura"
                            >
                              <span className="mdi mdi-delete-outline"></span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Modal: Editar / Añadir Datos Contables de una Factura */}
      {editingInvoice && (
        <div className="modal-overlay" onClick={() => setEditingInvoice(null)}>
          <div className="modal-container invoice-modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2 style={{ margin: 0 }}>Datos Contables: {editingInvoice.filename}</h2>
                <small style={{ color: '#94a3b8' }}>Puedes corregir los datos o añadir varias filas si este PDF contiene varias facturas.</small>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <a
                  href={getInvoiceFileUrl(editingInvoice._id, false)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm btn-secondary"
                >
                  <span className="mdi mdi-eye-outline" style={{ marginRight: '4px' }}></span>
                  Ver Archivo
                </a>
                <button className="modal-close-btn mdi mdi-close" onClick={() => setEditingInvoice(null)} />
              </div>
            </div>

            <form onSubmit={handleSaveEntries}>
              <div className="modal-body" style={{ maxHeight: '65vh', overflowY: 'auto', padding: '16px' }}>
                {editingEntries.map((entry, idx) => (
                  <div key={idx} className="entry-edit-card">
                    <div className="entry-edit-header">
                      <strong>Factura #{idx + 1}</strong>
                      {editingEntries.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => setEditingEntries((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          Quitar fila
                        </button>
                      )}
                    </div>
                    <div className="entry-edit-grid">
                      <div className="form-group">
                        <label>Nº Factura</label>
                        <input
                          type="text"
                          value={entry.invoiceNumber}
                          onChange={(e) => handleEntryChange(idx, 'invoiceNumber', e.target.value)}
                          placeholder="Ej: F-2026-001"
                        />
                      </div>
                      <div className="form-group">
                        <label>Fecha Factura</label>
                        <input
                          type="date"
                          value={/^\d{4}-\d{2}-\d{2}$/.test(entry.invoiceDate) ? entry.invoiceDate : ''}
                          onChange={(e) => handleEntryChange(idx, 'invoiceDate', e.target.value)}
                        />
                      </div>
                      <div className="form-group">
                        <label>Proveedor</label>
                        <input
                          type="text"
                          value={entry.supplierName}
                          onChange={(e) => handleEntryChange(idx, 'supplierName', e.target.value)}
                          placeholder="Nombre o Razón Social"
                        />
                      </div>
                      <div className="form-group">
                        <label>NIF / CIF Proveedor</label>
                        <input
                          type="text"
                          value={entry.supplierNif}
                          onChange={(e) => handleEntryChange(idx, 'supplierNif', e.target.value)}
                          placeholder="Ej: B12345678"
                        />
                      </div>
                      <div className="form-group" style={{ gridColumn: 'span 2' }}>
                        <label>Concepto</label>
                        <input
                          type="text"
                          value={entry.concept}
                          onChange={(e) => handleEntryChange(idx, 'concept', e.target.value)}
                          placeholder="Ej: Bebidas, alimentación, luz..."
                        />
                      </div>
                      <div className="form-group">
                        <label>Base Imponible (€)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={entry.taxBase}
                          onChange={(e) => handleEntryChange(idx, 'taxBase', e.target.value)}
                        />
                      </div>
                      <div className="form-group">
                        <label>% IVA</label>
                        <input
                          type="number"
                          step="0.01"
                          value={entry.vatRate}
                          onChange={(e) => handleEntryChange(idx, 'vatRate', e.target.value)}
                        />
                      </div>
                      <div className="form-group">
                        <label>Cuota IVA (€)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={entry.vatAmount}
                          onChange={(e) => handleEntryChange(idx, 'vatAmount', e.target.value)}
                        />
                      </div>
                      <div className="form-group">
                        <label>Total Factura (€)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={entry.totalAmount}
                          onChange={(e) => handleEntryChange(idx, 'totalAmount', e.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setEditingEntries((prev) => [...prev, { ...EMPTY_ENTRY }])}
                >
                  <span className="mdi mdi-plus"></span> Añadir otra factura dentro de este archivo
                </button>
              </div>

              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', padding: '16px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setEditingInvoice(null)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingEntries}>
                  {savingEntries ? 'Guardando...' : 'Guardar Datos en Tabla'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Configurar Clave IA Gemini */}
      {showAiModal && (
        <div className="modal-overlay" onClick={() => setShowAiModal(false)}>
          <div className="modal-container invoice-modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Configurar Lectura Automática (IA)</h2>
              <button className="modal-close-btn mdi mdi-close" onClick={() => setShowAiModal(false)} />
            </div>
            <form onSubmit={handleSaveAiKey}>
              <div className="modal-body" style={{ padding: '20px' }}>
                <p style={{ fontSize: '13px', color: '#cbd5e1', marginTop: 0 }}>
                  Estado actual:{' '}
                  <strong style={{ color: aiConfigured ? '#10b981' : '#f59e0b' }}>
                    {aiConfigured
                      ? `Activa (${aiSource === 'env' ? 'variable de entorno' : 'guardada en ajustes'})`
                      : 'Pendiente de configurar'}
                  </strong>
                </p>
                <div className="ai-steps-box">
                  <p><strong>Cómo conseguir tu clave gratuita en 1 minuto:</strong></p>
                  <ol style={{ margin: '6px 0 0 18px', padding: 0, fontSize: '13px', lineHeight: 1.6 }}>
                    <li>
                      Abre{' '}
                      <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" style={{ color: '#818cf8' }}>
                        aistudio.google.com/apikey
                      </a>{' '}
                      con tu cuenta de Google.
                    </li>
                    <li>Pulsa <strong>Create API key</strong> y copia la clave (empieza por <code>AIza...</code>).</li>
                    <li>Pégala aquí abajo y pulsa <strong>Guardar y Verificar</strong>.</li>
                  </ol>
                </div>
                <div className="form-group" style={{ marginTop: '14px' }}>
                  <label>Clave API de Google Gemini</label>
                  <input
                    type="password"
                    value={geminiKeyInput}
                    onChange={(e) => setGeminiKeyInput(e.target.value)}
                    placeholder={aiConfigured ? 'Pega una nueva clave para reemplazarla (o deja vacío para quitar)' : 'AIzaSy...'}
                  />
                </div>
              </div>
              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', padding: '16px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowAiModal(false)}>
                  Cerrar
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingAiKey}>
                  {savingAiKey ? 'Verificando...' : 'Guardar y Verificar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
