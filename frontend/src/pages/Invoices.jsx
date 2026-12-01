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
            <h2>Documentos del {selectedQuarter}º Trimestre {selectedYear}</h2>
            <button className="btn btn-secondary btn-sm" onClick={fetchInvoices}>
              <span className="mdi mdi-refresh"></span> Actualizar
            </button>
          </div>

          {loading ? (
            <div className="loading-container">
              <div className="spinner" />
              <p>Cargando facturas...</p>
            </div>
          ) : invoices.length === 0 ? (
            <div className="empty-state">
              <span className="mdi mdi-file-outline empty-icon"></span>
              <p>No hay facturas subidas en este trimestre.</p>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="invoices-table">
                <thead>
                  <tr>
                    <th>Documento</th>
                    <th>Notas</th>
                    <th>Fecha de Subida</th>
                    <th className="text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map(invoice => (
                    <tr key={invoice._id}>
                      <td className="invoice-file-cell">
                        <span className={`mdi ${getFileIcon(invoice.filename)} file-type-icon`}></span>
                        <div className="file-info">
                          <span className="file-name" title={invoice.filename}>{invoice.filename}</span>
                        </div>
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
