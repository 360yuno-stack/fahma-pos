import { useState, useEffect, useRef } from 'react';
import { invoicesAPI } from '../services/api';
import { useToast } from '../context/ToastContext';
import './Invoices.css';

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
  const fileInputRef = useRef(null);

  // Generar años desde 2024 hasta 2030
  const years = [2024, 2025, 2026, 2027, 2028, 2029, 2030];
  const quarters = [
    { value: 1, label: '1º Trimestre (Ene - Mar)' },
    { value: 2, label: '2º Trimestre (Abr - Jun)' },
    { value: 3, label: '3º Trimestre (Jul - Sep)' },
    { value: 4, label: '4º Trimestre (Oct - Dic)' }
  ];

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
    setFiles([]);
    setNotes('');
    setSearchQuery('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [section]);

  useEffect(() => {
    fetchInvoices();
  }, [selectedYear, selectedQuarter, section]);

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      setFiles(Array.from(e.target.files));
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
      const msg = res.data?.message || (files.length > 1 
        ? `${files.length} facturas subidas correctamente` 
        : 'Factura subida correctamente');
      addToast(msg, 'success');
      setFiles([]);
      setNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      fetchInvoices();
    } catch (err) {
      addToast(err.response?.data?.message || 'Error al subir las facturas', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('¿Estás seguro de que quieres eliminar esta factura?')) return;
    try {
      await invoicesAPI.delete(id);
      addToast('Factura eliminada correctamente', 'success');
      fetchInvoices();
    } catch (err) {
      addToast(err.response?.data?.message || 'Error al eliminar la factura', 'error');
    }
  };

  const getInvoiceFileUrl = (invoiceId, download = false) => {
    const envUrl = import.meta.env.VITE_API_URL;
    const baseUrl = envUrl ? envUrl.replace(/\/api\/?$/, '') : `http://${window.location.hostname}:5000`;
    return `${baseUrl}/api/invoices/${invoiceId}/file${download ? '?download=true' : ''}`;
  };

  const getFileIcon = (filename) => {
    const ext = filename.split('.').pop().toLowerCase();
    if (ext === 'pdf') return 'mdi-file-pdf-box text-danger';
    if (['xls', 'xlsx', 'csv'].includes(ext)) return 'mdi-file-excel-box text-success';
    if (['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'].includes(ext)) return 'mdi-file-image-outline text-warning';
    return 'mdi-file-document-outline text-primary';
  };

  const getFileExt = (filename) => {
    const parts = (filename || '').split('.');
    return parts.length > 1 ? parts.pop().toUpperCase() : 'ARCHIVO';
  };

  const filteredInvoices = invoices.filter((inv) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      (inv.filename || '').toLowerCase().includes(q) ||
      (inv.notes || '').toLowerCase().includes(q)
    );
  });

  const handleExportCSV = () => {
    if (filteredInvoices.length === 0) {
      addToast('No hay facturas para exportar en este trimestre', 'warning');
      return;
    }

    let csvContent = '\uFEFF'; // BOM UTF-8 para Excel en español
    csvContent += `N;Seccion;Ano;Trimestre;Documento;Formato;Notas;Subido Por;Fecha de Subida;Enlace\n`;

    filteredInvoices.forEach((inv, idx) => {
      const uploader = inv.uploadedBy
        ? `${inv.uploadedBy.firstName || ''} ${inv.uploadedBy.lastName || ''}`.trim() || inv.uploadedBy.username || ''
        : '';
      const dateStr = inv.createdAt
        ? `${new Date(inv.createdAt).toLocaleDateString('es-ES')} ${new Date(inv.createdAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`
        : '';
      const esc = (val) => `"${String(val || '').replace(/"/g, '""').replace(/[\r\n]+/g, ' ')}"`;
      csvContent += [
        idx + 1,
        esc(title),
        inv.year || selectedYear,
        `T${inv.quarter || selectedQuarter}`,
        esc(inv.filename),
        esc(getFileExt(inv.filename)),
        esc(inv.notes || ''),
        esc(uploader),
        esc(dateStr),
        esc(getInvoiceFileUrl(inv._id, false))
      ].join(';') + '\n';
    });

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `listado_facturas_${section}_${selectedYear}_T${selectedQuarter}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addToast(`Listado exportado (${filteredInvoices.length} facturas)`, 'success');
  };

  const handlePrintList = () => {
    if (filteredInvoices.length === 0) {
      addToast('No hay facturas para imprimir en este trimestre', 'warning');
      return;
    }
    const win = window.open('', '_blank', 'width=900,height=700');
    const escHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rowsHtml = filteredInvoices.map((inv, idx) => {
      const dateStr = inv.createdAt
        ? `${new Date(inv.createdAt).toLocaleDateString('es-ES')} ${new Date(inv.createdAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`
        : '';
      return `
        <tr>
          <td>${idx + 1}</td>
          <td><strong>${escHtml(inv.filename)}</strong></td>
          <td>${escHtml(getFileExt(inv.filename))}</td>
          <td>T${inv.quarter || selectedQuarter} ${inv.year || selectedYear}</td>
          <td>${escHtml(inv.notes || '—')}</td>
          <td>${escHtml(dateStr)}</td>
        </tr>
      `;
    }).join('');

    win.document.write(`
      <html>
        <head>
          <title>Listado Facturas - ${title} (T${selectedQuarter} ${selectedYear})</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #1e293b; }
            h1 { margin: 0 0 4px 0; font-size: 20px; }
            p { margin: 0 0 16px 0; color: #64748b; font-size: 13px; }
            table { width: 100%; border-collapse: collapse; font-size: 13px; }
            th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
            th { background: #f1f5f9; }
          </style>
        </head>
        <body onload="window.print();">
          <h1>Listado de Facturas - ${title}</h1>
          <p>Período: ${selectedQuarter}º Trimestre ${selectedYear} | Total documentos: ${filteredInvoices.length}</p>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Documento</th>
                <th>Formato</th>
                <th>Período</th>
                <th>Notas</th>
                <th>Fecha de Subida</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
  };

  return (
    <div className="invoices-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">{title}</h1>
          <p className="page-subtitle">{subtitle}</p>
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
                {years.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>

            <div className="form-group">
              <label>Trimestre</label>
              <select value={selectedQuarter} onChange={(e) => setSelectedQuarter(Number(e.target.value))}>
                {quarters.map(q => <option key={q.value} value={q.value}>{q.label}</option>)}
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
          </form>
        </div>

        {/* Panel Derecho: Lista de Documentos */}
        <div className="invoices-card list-section">
          <div className="list-header">
            <div>
              <h2>Documentos del {selectedQuarter}º Trimestre {selectedYear} ({filteredInvoices.length})</h2>
            </div>
            <div className="list-actions">
              <input
                type="text"
                className="invoice-search-input"
                placeholder="Buscar documento o nota..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button className="btn btn-secondary btn-sm" onClick={handleExportCSV} title="Exportar tabla a Excel / CSV">
                <span className="mdi mdi-file-excel-outline"></span> Exportar Tabla
              </button>
              <button className="btn btn-secondary btn-sm" onClick={handlePrintList} title="Imprimir listado de facturas">
                <span className="mdi mdi-printer-outline"></span> Imprimir
              </button>
              <button className="btn btn-secondary btn-sm" onClick={fetchInvoices}>
                <span className="mdi mdi-refresh"></span> Actualizar
              </button>
            </div>
          </div>

          {loading ? (
            <div className="loading-container">
              <div className="spinner" />
              <p>Cargando facturas...</p>
            </div>
          ) : filteredInvoices.length === 0 ? (
            <div className="empty-state">
              <span className="mdi mdi-file-outline empty-icon"></span>
              <p>{invoices.length === 0 ? 'No hay facturas subidas en este trimestre.' : 'No hay facturas que coincidan con la búsqueda.'}</p>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="invoices-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Documento</th>
                    <th>Período</th>
                    <th>Notas</th>
                    <th>Fecha de Subida</th>
                    <th className="text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvoices.map((invoice, idx) => (
                    <tr key={invoice._id}>
                      <td className="invoice-index-cell">{idx + 1}</td>
                      <td className="invoice-file-cell">
                        <span className={`mdi ${getFileIcon(invoice.filename)} file-type-icon`}></span>
                        <div className="file-info">
                          <span className="file-name" title={invoice.filename}>{invoice.filename}</span>
                          <span className="file-meta-badge">{getFileExt(invoice.filename)}</span>
                        </div>
                      </td>
                      <td className="invoice-period-cell">
                        T{invoice.quarter || selectedQuarter} {invoice.year || selectedYear}
                      </td>
                      <td>
                        <span className="invoice-notes">{invoice.notes || '—'}</span>
                      </td>
                      <td className="invoice-date-cell">
                        {new Date(invoice.createdAt).toLocaleDateString()} {new Date(invoice.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="text-right">
                        <div className="action-buttons">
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
                            onClick={() => handleDelete(invoice._id)} 
                            className="btn btn-icon btn-outline-danger" 
                            title="Eliminar Factura"
                          >
                            <span className="mdi mdi-delete-outline"></span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
