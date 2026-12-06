// ============================================
// CONFIGURACIÓN
// ============================================

const WORKER_URL = 'https://proconstruccionmx-proxy.proconstruccionmx.workers.dev';


// ============================================
// FUNCIÓN PARA ESCAPAR HTML (Fase 3.1)
// ============================================
function escapeHtml(texto) {
    if (texto === null || texto === undefined) return '';
    return String(texto)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// ============================================
// ⭐ ETAPA 2: NORMALIZACIÓN DE LOCALIDADES Y ALIAS
// Resuelve acentos, mayúsculas, espacios, prefijos y sinónimos.
// ============================================

// Normaliza un texto de localidad: trim, lowercase, sin acentos, espacios colapsados
function normalizarLocalidad(texto) {
    if (!texto) return '';
    return String(texto)
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

// Tabla de alias: variantes conocidas → forma canónica (la que usa la hoja Condiciones)
// Cada vez que se agregue una localidad nueva con variantes, agregar aquí.
const ALIAS_LOCALIDADES = {
    // CDMX y variantes
    'cdmx': 'CDMX',
    'ciudad de mexico': 'CDMX',
    'distrito federal': 'CDMX',
    'df': 'CDMX',
    'mexico df': 'CDMX',

    // Tecámac y variantes
    'tecamac': 'Tecamac',
    'tecamac de felipe villanueva': 'Tecamac',

    // Coacalco y variantes
    'coacalco': 'Coacalco',
    'coacalco de berriozabal': 'Coacalco',

    // Ecatepec y variantes
    'ecatepec': 'Ecatepec',
    'ecatepec de morelos': 'Ecatepec',
    'san cristobal ecatepec': 'Ecatepec'
};

// Resuelve una localidad a su forma canónica (aplica normalización + alias)
function resolverLocalidad(texto) {
    const normalizado = normalizarLocalidad(texto);
    if (!normalizado) return '';
    if (ALIAS_LOCALIDADES[normalizado]) return ALIAS_LOCALIDADES[normalizado];
    return normalizado;
}

// Compara dos localidades (ambas pasan por resolverLocalidad)
function localidadCoincide(localidadA, localidadB) {
    const a = resolverLocalidad(localidadA);
    const b = resolverLocalidad(localidadB);
    if (!a || !b) return false;
    return a === b;
}

// ⭐ Nombres de hoja (necesarios para guardarFilaGoogleSheets)
const HOJA_PRODUCTOS = 'Hoja 1';
const HOJA_BASE_CLIENTES = 'Hoja 1';
const HOJA_DIRECCIONES = 'Direcciones';
const HOJA_FACTURACION = 'Facturacion';
const HOJA_EST_PRODUCTOS = 'Productos';
const HOJA_EST_CLIENTES = 'Clientes';
const HOJA_PRECIOS_ESPECIALES = 'Hoja 1';

const EMAIL_VENTAS = 'ventas@proconstruccionmx.com';
const DIAS_CREDITO_FIJO = 28;
const SUCURSAL_WEB = 'Web';
const PESO_MINIMO_TONELADA = 1000;

let clienteData = null;
let productosGlobales = [];
let preciosEspecialesGlobales = [];
let condicionesProveedorGlobales = [];   // ⭐ NUEVO (Etapa 1)
let categoriasGlobales = [];              // ⭐ NUEVO (Etapa 10)
window.categoriaActivaRuta = [];          // ⭐ ETAPA 10: ruta de categorías seleccionada (array de niveles)
let carrito = [];
let pagoSeleccionado = null;
let comprobanteBase64 = null;
let comprobanteNombre = null;
let comprobanteTipo = null;
let direccionesCliente = [];
let facturacionCliente = [];
let direccionSeleccionadaId = null;
let requiereFactura = false;
let datosFacturaSeleccionados = null;

let historialVentas = [];
let ventasDetalladas = [];
let productosMasComprados = [];

let clienteCreditoHabilitado = false;
let clienteLimiteCreditoPeso = 0;
let clienteLimiteCreditoMonto = 0;

let infoCreditoCalculado = null;

let creditosPendientes = [];
let creditoSeleccionadoParaPago = null;

let comprobanteCreditoBase64 = null;
let comprobanteCreditoNombre = null;

let fechaEntregaSeleccionada = null;

let direccionSeleccionadaNombre = null;

// ============================================
// ⭐ FUNCIÓN AUXILIAR: FETCH AUTENTICADO AL WORKER
// ============================================
async function fetchAutenticado(url, opciones = {}) {
    const token = sessionStorage.getItem('sessionToken');
    
    if (!token) {
        console.error('❌ No hay token de sesión. Redirigiendo a login...');
        sessionStorage.clear();
        window.location.href = 'login.html';
        throw new Error('No hay token de sesión');
    }
    
    const headers = {
        ...(opciones.headers || {}),
        'Authorization': `Bearer ${token}`
    };
    
       // ⭐ ETAPA 8: Forzar no-cache en todas las peticiones autenticadas
    // Esto evita que el navegador reutilice respuestas viejas (precios, productos, etc.)
       // ⭐ ETAPA 8: Forzar no-cache en todas las peticiones autenticadas
    // Esto evita que el navegador reutilice respuestas viejas (precios, productos, etc.)
    const response = await fetch(url, {
        ...opciones,
        headers: headers,
        cache: 'no-store'
    });
    
    if (response.status === 401) {
        console.error('❌ Sesión inválida o expirada. Redirigiendo a login...');
        sessionStorage.clear();
        window.location.href = 'login.html';
        throw new Error('Sesión inválida');
    }
    
    return response;
}

// ============================================
// FUNCIÓN PARA PARSEAR FECHAS CORRECTAMENTE
// ============================================

function parseFechaGoogleSheets(fechaStr) {
    if (!fechaStr) return null;
    
    if (typeof fechaStr === 'object' && fechaStr !== null) {
        if (typeof fechaStr.getTime === 'function') {
            try {
                const time = fechaStr.getTime();
                if (!isNaN(time)) {
                    const fecha = new Date(time);
                    if (!isNaN(fecha.getTime())) {
                        return fecha;
                    }
                }
            } catch (e) {}
        }
        if (fechaStr instanceof Date && !isNaN(fechaStr.getTime())) {
            return fechaStr;
        }
    }
    
    if (typeof fechaStr === 'number') {
        const fecha = new Date(fechaStr);
        if (!isNaN(fecha.getTime())) {
            return fecha;
        }
        return null;
    }
    
    const fechaString = String(fechaStr).trim();
    if (!fechaString) return null;
    
    const regex = /^(\d{1,2})\/(\d{1,2})\/(\d{4}),\s*(\d{1,2}):(\d{2}):(\d{2})$/;
    const match = fechaString.match(regex);
    
    if (match) {
        const dia = parseInt(match[1]);
        const mes = parseInt(match[2]) - 1;
        const anio = parseInt(match[3]);
        const hora = parseInt(match[4]);
        const minuto = parseInt(match[5]);
        const segundo = parseInt(match[6]);
        
        const fecha = new Date(anio, mes, dia, hora, minuto, segundo);
        if (!isNaN(fecha.getTime())) {
            return fecha;
        }
    }
    
    const regexFecha = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
    const matchFecha = fechaString.match(regexFecha);
    if (matchFecha) {
        const dia = parseInt(matchFecha[1]);
        const mes = parseInt(matchFecha[2]) - 1;
        const anio = parseInt(matchFecha[3]);
        const fecha = new Date(anio, mes, dia);
        if (!isNaN(fecha.getTime())) {
            return fecha;
        }
    }
    
    const fecha = new Date(fechaString);
    if (!isNaN(fecha.getTime())) {
        return fecha;
    }
    
    const fechaISO = new Date(fechaString.replace(/\//g, '-'));
    if (!isNaN(fechaISO.getTime())) {
        return fechaISO;
    }
    
    const timestamp = parseFloat(fechaString);
    if (!isNaN(timestamp)) {
        const fechaTimestamp = new Date(timestamp);
        if (!isNaN(fechaTimestamp.getTime())) {
            return fechaTimestamp;
        }
    }
    
    if (fechaString.includes('Date(')) {
        try {
            const matchDate = fechaString.match(/Date\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/);
            if (matchDate) {
                const anio = parseInt(matchDate[1]);
                const mes = parseInt(matchDate[2]);
                const dia = parseInt(matchDate[3]);
                const hora = parseInt(matchDate[4]) || 0;
                const minuto = parseInt(matchDate[5]) || 0;
                const segundo = parseInt(matchDate[6]) || 0;
                const fecha = new Date(anio, mes, dia, hora, minuto, segundo);
                if (!isNaN(fecha.getTime())) {
                    return fecha;
                }
            }
        } catch (e) {}
    }
    
    console.warn('⚠️ No se pudo parsear la fecha:', fechaStr);
    return null;
}

function formatearFecha(fechaStr) {
    const fecha = parseFechaGoogleSheets(fechaStr);
    if (!fecha) return 'Fecha no disponible';
    if (fecha instanceof Date && !isNaN(fecha.getTime())) {
        return fecha.toLocaleDateString('es-MX', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        });
    }
    return 'Fecha no disponible';
}

function formatearFechaCompleta(fechaStr) {
    const fecha = parseFechaGoogleSheets(fechaStr);
    if (!fecha) return 'Fecha no disponible';
    if (fecha instanceof Date && !isNaN(fecha.getTime())) {
        return fecha.toLocaleDateString('es-MX', {
            day: '2-digit',
            month: 'long',
            year: 'numeric'
        });
    }
    return 'Fecha no disponible';
}

function formatearFechaHora(fechaStr) {
    const fecha = parseFechaGoogleSheets(fechaStr);
    if (!fecha) return 'Fecha no disponible';
    if (fecha instanceof Date && !isNaN(fecha.getTime())) {
        return fecha.toLocaleString('es-MX', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }
    return 'Fecha no disponible';
}

// ============================================
// INICIALIZACIÓN
// ============================================
document.addEventListener('DOMContentLoaded', async function() {
    console.log('🚀 Iniciando dashboard...');
    
    if (sessionStorage.getItem('userLoggedIn') !== 'true') {
        window.location.href = 'login.html';
        return;
    }

    if (!sessionStorage.getItem('sessionToken')) {
        console.error('❌ No hay token de sesión. Redirigiendo a login...');
        sessionStorage.clear();
        window.location.href = 'login.html';
        return;
    }

    // ⭐ Bloque 1: Control del splash screen
    iniciarSplashScreen();
    
    const email = sessionStorage.getItem('userEmail');
    
    try {
                await cargarDatosCliente(email);
        actualizarTexto()
               await cargarProductos();
        actualizarTexto()
        await cargarCategorias();          // ⭐ ETAPA 10
        actualizarTexto()
        await cargarPreciosEspeciales();
        actualizarTexto()
        await cargarCondicionesProveedor();   // ⭐ NUEVO (Etapa 1)
        actualizarTexto()
        await cargarDireccionesCliente();
        actualizarTexto()
        // ⭐ ETAPA 2: Inicializar el selector de dirección inicial DESPUÉS de cargar direcciones
        inicializarPasoDireccion();
        await cargarFacturacionCliente();
        actualizarTexto()
        await cargarHistorialCompras();
        actualizarTexto()
        
        configurarTabs();
        
        if (clienteData) {
            document.getElementById('welcomeName').textContent = clienteData.nombre;
        }
        
              console.log('✅ Dashboard inicializado correctamente');
        
        // ⭐ Ocultar splash con fade-out
        finalizarSplashScreen();
        
        // ⭐ ETAPA 8: Iniciar actualización automática cada 5 minutos
        iniciarActualizacionAutomatica();
        
    } catch (error) {
        console.error('❌ Error al inicializar dashboard:', error);
        mostrarErrorSplash('No se pudieron cargar tus datos. Revisa tu conexión e intenta de nuevo.');
    }
});
// ============================================
// FUNCIONES PARA APPS SCRIPT (CON NO-CORS)
// ============================================

async function guardarFilaGoogleSheets(sheetName, datos) {
    try {
        console.log('📝 guardarFilaGoogleSheets - SheetName:', sheetName);
        console.log('📝 guardarFilaGoogleSheets - Datos:', datos);
        
        const body = {
            action: 'guardarFila',
            sheetName: sheetName,
            datos: datos
        };
        
        const response = await fetchAutenticado(`${WORKER_URL}/ventas`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify(body)
        });
        
        const result = await response.json();
        console.log(`✅ Respuesta del Worker para ${sheetName}:`, result);
        return result;
        
    } catch (error) {
        console.error(`❌ Error al guardar fila en ${sheetName}:`, error);
        return { success: false, error: error.toString() };
    }
}

async function agregarDireccionEnSheets(direccion) {
    try {
        console.log('📝 Enviando a Worker DIRECCIONES - AGREGAR:', direccion);
        
        const response = await fetchAutenticado(`${WORKER_URL}/direcciones`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify({
                action: 'agregar',
                codigo: direccion.codigo,
                nombre: direccion.nombre,
                calle: direccion.calle,
                colonia: direccion.colonia,
                alcaldia: direccion.alcaldia,
                estado: direccion.estado,
                cp: direccion.cp,
                mapsUrl: direccion.mapsUrl || '',
                telefono: direccion.telefono,
                nombreRecibe: direccion.nombreRecibe
            })
        });
        
        const result = await response.json();
        console.log('✅ Respuesta del Worker (AGREGAR):', result);
        return result;
        
    } catch (error) {
        console.error('Error al agregar dirección:', error);
        return { success: false, error: error.toString() };
    }
}

async function actualizarDireccionEnSheets(fila, datos) {
    try {
        const filaEnviar = fila;
        console.log('📝 Enviando a Worker DIRECCIONES - ACTUALIZAR - Fila:', filaEnviar);
        console.log('📝 Datos:', datos);
        
        const body = {
            action: 'actualizar',
            fila: filaEnviar,
            codigo: datos.codigo || sessionStorage.getItem('codigoCliente'),
            nombre: datos.nombre,
            calle: datos.calle,
            colonia: datos.colonia,
            alcaldia: datos.alcaldia,
            estado: datos.estado,
            cp: datos.cp,
            mapsUrl: datos.mapsUrl || '',
            telefono: datos.telefono,
            nombreRecibe: datos.nombreRecibe,
            timestamp: Date.now()
        };
        
        const response = await fetchAutenticado(`${WORKER_URL}/direcciones`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify(body)
        });
        
        const result = await response.json();
        console.log('✅ Respuesta del Worker (ACTUALIZAR):', result);
        return result;
        
    } catch (error) {
        console.error('Error al actualizar dirección:', error);
        return { success: false, error: error.toString() };
    }
}

async function eliminarDireccionEnSheets(fila) {
    try {
        const filaEnviar = fila;
        console.log('🗑️ Enviando a Worker DIRECCIONES - ELIMINAR - Fila:', filaEnviar);
        
        const body = {
            action: 'eliminar',
            fila: filaEnviar,
            timestamp: Date.now()
        };
        
        const response = await fetchAutenticado(`${WORKER_URL}/direcciones`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify(body)
        });
        
        const result = await response.json();
        console.log('✅ Respuesta del Worker (ELIMINAR):', result);
        return result;
        
    } catch (error) {
        console.error('Error al eliminar dirección:', error);
        return { success: false, error: error.toString() };
    }
}

// ============================================
// FUNCIONES DE FACTURACIÓN
// ============================================

async function cargarFacturacionCliente() {
    try {
        const codigoCliente = sessionStorage.getItem('codigoCliente');
        if (!codigoCliente) {
            console.warn('⚠️ No hay código de cliente disponible');
            return;
        }
        
        const url = `${WORKER_URL}/facturacion`;
        
        const response = await fetchAutenticado(url);
        const text = await response.text();
        
        if (text.includes('<!DOCTYPE html>') || text.includes('Sign in')) {
            console.error('❌ El Apps Script no está accesible.');
            facturacionCliente = [];
            renderizarFacturacion();
            return;
        }
        
        let data;
        try {
            data = JSON.parse(text);
        } catch (e) {
            console.error('❌ Error al parsear JSON:', e);
            facturacionCliente = [];
            renderizarFacturacion();
            return;
        }
        
        if (!data.success || !data.data) {
            console.error('❌ El Apps Script devolvió un error:', data.error || 'Sin datos');
            facturacionCliente = [];
            renderizarFacturacion();
            return;
        }
        
        facturacionCliente = [];
        
        for (const row of data.data) {
            const codigo = String(row.ID || row.id || '').trim();
            if (codigo === codigoCliente) {
                const nombre = String(row.Nombre || row.nombre || 'Sin nombre').trim();
                
                facturacionCliente.push({
                    fila: data.data.indexOf(row) + 2,
                    codigo: codigo,
                    nombre: nombre,
                    razonSocial: String(row['Razón Social'] || row['Razon Social'] || row['RazónSocial'] || row['razonSocial'] || '').trim(),
                    rfc: String(row.RFC || row.rfc || '').trim(),
                    usoCFDI: String(row['Uso de CFDI'] || row['Uso CFDI'] || row['UsoCFDI'] || row['usoCFDI'] || '').trim(),
                    cp: String(row['C.P.'] || row['CP'] || row['C.P'] || row['cp'] || '').trim(),
                    regimen: String(row['Régimen Fiscal'] || row['Regimen Fiscal'] || row['RegimenFiscal'] || row['regimen'] || '').trim(),
                    correo: String(row.Correo || row.correo || '').trim()
                });
            }
        }
        
        renderizarFacturacion();
        actualizarSelectorFacturacion();
        
    } catch (error) {
        console.error('❌ Error al cargar facturación:', error);
        facturacionCliente = [];
        renderizarFacturacion();
    }
}

function renderizarFacturacion() {
    const container = document.getElementById('facturacionContent');
    if (!container) return;
    
    if (facturacionCliente.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-file-invoice"></i>
                <h4>Sin datos de facturación registrados</h4>
                <p>Agrega tus datos de facturación para poder facturar tus compras.</p>
                <button class="btn-primary" style="margin-top:1rem;padding:0.8rem 2rem;" onclick="abrirModalAgregarFacturacion()">
                    <i class="fas fa-plus"></i> Agregar datos de facturación
                </button>
            </div>
        `;
        return;
    }
    
    let html = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.5rem; flex-wrap:wrap; gap:0.5rem;">
            <h3 style="margin:0; color:var(--primary-dark);">Tus datos de facturación</h3>
            <button class="btn-primary" onclick="abrirModalAgregarFacturacion()" style="padding:0.6rem 1.5rem; font-size:0.9rem;">
                <i class="fas fa-plus"></i> Agregar nuevo
            </button>
        </div>
        <div class="facturacion-grid">
    `;
    
        facturacionCliente.forEach((fact, index) => {
        html += `
            <div class="facturacion-card" id="fact-card-${index}">
                <div class="facturacion-header">
                    <h4><i class="fas fa-file-invoice"></i> ${escapeHtml(fact.nombre) || 'Sin nombre'}</h4>
                    <div class="facturacion-actions">
                        <button class="btn-editar" onclick="editarFacturacion(${index})">
                            <i class="fas fa-edit"></i> Editar
                        </button>
                        <button class="btn-eliminar" onclick="eliminarFacturacion(${index})">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </div>
                <div class="facturacion-body">
                    <p><strong>Razón Social:</strong> ${escapeHtml(fact.razonSocial) || '---'}</p>
                    <p><strong>RFC:</strong> ${escapeHtml(fact.rfc) || '---'}</p>
                    <p><strong>Uso de CFDI:</strong> ${escapeHtml(fact.usoCFDI) || '---'}</p>
                    <p><strong>Código Postal:</strong> ${escapeHtml(fact.cp) || '---'}</p>
                    <p><strong>Régimen Fiscal:</strong> ${escapeHtml(fact.regimen) || '---'}</p>
                    <p><strong>Correo:</strong> ${escapeHtml(fact.correo) || '---'}</p>
                </div>
            </div>
        `;
    });
    html += `</div>`;
    container.innerHTML = html;
}

function actualizarSelectorFacturacion() {
    const select = document.getElementById('facturaRazonSocialSelect');
    if (!select) return;
    
    select.innerHTML = '<option value="">-- Selecciona una razón social --</option>';
    facturacionCliente.forEach((fact, index) => {
        const option = document.createElement('option');
        option.value = index;
        option.textContent = fact.razonSocial || fact.nombre || `Facturación ${index + 1}`;
        select.appendChild(option);
    });
    select.value = '';
}


// ============================================
// EDITAR FACTURACIÓN
// ============================================

function editarFacturacion(index) {
    const fact = facturacionCliente[index];
    if (!fact) {
        console.error('❌ Datos de facturación no encontrados en índice:', index);
        mostrarNotificacion('❌ Error: No se encontraron los datos de facturación.');
        return;
    }
    
    console.log('✏️ EDITANDO FACTURACIÓN - Nombre:', fact.nombre);
    console.log('✏️ EDITANDO FACTURACIÓN - Fila REAL:', fact.fila);
    
    document.getElementById('editFactIndex').value = index;
    document.getElementById('editFactFila').value = fact.fila;
    document.getElementById('editFactRazonSocial').value = fact.razonSocial || '';
    document.getElementById('editFactRFC').value = fact.rfc || '';
    document.getElementById('editFactUsoCFDI').value = fact.usoCFDI || '';
    document.getElementById('editFactCP').value = fact.cp || '';
    document.getElementById('editFactRegimen').value = fact.regimen || '';
    document.getElementById('editFactCorreo').value = fact.correo || '';
    
    document.getElementById('modalEditarFacturacion').classList.add('active');
}

function cerrarModalEditarFacturacion() {
    document.getElementById('modalEditarFacturacion').classList.remove('active');
}

async function guardarEdicionFacturacion() {
    const index = parseInt(document.getElementById('editFactIndex').value);
    const fact = facturacionCliente[index];
    if (!fact) {
        mostrarNotificacion('❌ Error: No se encontraron los datos de facturación a editar.');
        return;
    }
    
    const fila = parseInt(document.getElementById('editFactFila').value);
    console.log('💾 GUARDANDO FACTURACIÓN - Nombre:', fact.nombre);
    console.log('💾 GUARDANDO FACTURACIÓN - Fila REAL a actualizar:', fila);
    
    const datosActualizados = {
        codigo: fact.codigo,
        nombre: fact.nombre,
        razonSocial: document.getElementById('editFactRazonSocial').value.trim(),
        rfc: document.getElementById('editFactRFC').value.trim(),
        usoCFDI: document.getElementById('editFactUsoCFDI').value.trim(),
        cp: document.getElementById('editFactCP').value.trim(),
        regimen: document.getElementById('editFactRegimen').value.trim(),
        correo: document.getElementById('editFactCorreo').value.trim()
    };
    
    if (!datosActualizados.razonSocial || !datosActualizados.rfc || !datosActualizados.usoCFDI || 
        !datosActualizados.cp || !datosActualizados.regimen || !datosActualizados.correo) {
        mostrarNotificacion('⚠️ Todos los campos son obligatorios.');
        return;
    }
    
    const btn = document.querySelector('#modalEditarFacturacion .btn-enviar');
    btn.disabled = true;
    btn.innerHTML = '<span class="loading-spinner"></span> Guardando...';
    
    try {
        console.log('📝 Enviando a Worker - ACTUALIZAR FACTURACIÓN');
        console.log('📝 Datos:', datosActualizados);
        console.log('📝 Fila:', fila);
        
        const response = await fetchAutenticado(`${WORKER_URL}/facturacion`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify({
                action: 'actualizarFacturacion',
                fila: fila,
                codigo: fact.codigo,
                nombre: fact.nombre,
                razonSocial: datosActualizados.razonSocial,
                rfc: datosActualizados.rfc,
                usoCFDI: datosActualizados.usoCFDI,
                cp: datosActualizados.cp,
                regimen: datosActualizados.regimen,
                correo: datosActualizados.correo
            })
        });
        
        const result = await response.json();
        console.log('✅ Respuesta del Worker (ACTUALIZAR FACTURACIÓN):', result);
        
        facturacionCliente[index] = { ...fact, ...datosActualizados, fila: fila };
        renderizarFacturacion();
        actualizarSelectorFacturacion();
        cerrarModalEditarFacturacion();
        mostrarNotificacion('✅ Datos de facturación actualizados correctamente');
        
        setTimeout(() => cargarFacturacionCliente(), 1500);
        
    } catch (error) {
        console.error('❌ Error al actualizar facturación:', error);
        mostrarNotificacion('❌ Error al guardar los cambios. Intenta de nuevo.');
    }
    
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-save"></i> Guardar Cambios';
}

// ============================================
// ELIMINAR FACTURACIÓN
// ============================================

async function eliminarFacturacion(index) {
    const fact = facturacionCliente[index];
    if (!fact) {
        console.error('❌ Datos de facturación no encontrados en índice:', index);
        return;
    }
    
    console.log('🗑️ ELIMINANDO FACTURACIÓN - Nombre:', fact.nombre);
    console.log('🗑️ ELIMINANDO FACTURACIÓN - Fila REAL:', fact.fila);
    
    if (!confirm(`¿Seguro que quieres eliminar los datos de facturación de "${fact.nombre}"?`)) return;
    
    try {
        console.log('🗑️ Enviando a Worker - ELIMINAR FACTURACIÓN');
        console.log('🗑️ Fila:', fact.fila);
        
        const response = await fetchAutenticado(`${WORKER_URL}/facturacion`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify({
                action: 'eliminarFacturacion',
                fila: fact.fila
            })
        });
        const result = await response.json();
        console.log('✅ Respuesta del Worker (ELIMINAR FACTURACIÓN):', result);
        
        facturacionCliente.splice(index, 1);
        renderizarFacturacion();
        actualizarSelectorFacturacion();
        mostrarNotificacion('🗑️ Datos de facturación eliminados correctamente');
        
        setTimeout(() => cargarFacturacionCliente(), 1500);
        
    } catch (error) {
        console.error('❌ Error al eliminar facturación:', error);
        mostrarNotificacion('❌ Error al eliminar los datos de facturación.');
    }
}

// ============================================
// AGREGAR FACTURACIÓN (DESDE LA PESTAÑA)
// ============================================

function abrirModalAgregarFacturacion() {
    document.getElementById('modalAgregarFacturacion').classList.add('active');
    
    document.getElementById('agregarFactNombre').value = clienteData ? clienteData.nombre : '';
    document.getElementById('agregarFactRazonSocial').value = '';
    document.getElementById('agregarFactRFC').value = '';
    document.getElementById('agregarFactUsoCFDI').value = '';
    document.getElementById('agregarFactCP').value = '';
    document.getElementById('agregarFactRegimen').value = '';
    document.getElementById('agregarFactCorreo').value = clienteData ? clienteData.correo : '';
    document.getElementById('modalAgregarFactMensaje').style.display = 'none';
}

function cerrarModalAgregarFacturacion() {
    document.getElementById('modalAgregarFacturacion').classList.remove('active');
}

async function guardarNuevaFacturacion() {
    const codigoCliente = sessionStorage.getItem('codigoCliente');
    if (!codigoCliente) {
        mostrarNotificacion('⚠️ Error: No se pudo identificar al cliente.');
        return;
    }
    
    const datos = {
        codigo: codigoCliente,
        nombre: document.getElementById('agregarFactNombre').value.trim(),
        razonSocial: document.getElementById('agregarFactRazonSocial').value.trim(),
        rfc: document.getElementById('agregarFactRFC').value.trim(),
        usoCFDI: document.getElementById('agregarFactUsoCFDI').value.trim(),
        cp: document.getElementById('agregarFactCP').value.trim(),
        regimen: document.getElementById('agregarFactRegimen').value.trim(),
        correo: document.getElementById('agregarFactCorreo').value.trim()
    };
    
    if (!datos.razonSocial || !datos.rfc || !datos.usoCFDI || !datos.cp || !datos.regimen || !datos.correo) {
        mostrarMensajeModalAgregar('error', '⚠️ Todos los campos son obligatorios.');
        return;
    }
    
    const btn = document.querySelector('#modalAgregarFacturacion .btn-enviar');
    btn.disabled = true;
    btn.innerHTML = '<span class="loading-spinner"></span> Guardando...';
    
    try {
        console.log('📝 Enviando a Worker - AGREGAR FACTURACIÓN');
        console.log('📝 Datos:', datos);
        
        const response = await fetchAutenticado(`${WORKER_URL}/facturacion`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify({
                action: 'agregarFacturacion',
                codigo: datos.codigo,
                nombre: datos.nombre,
                razonSocial: datos.razonSocial,
                rfc: datos.rfc,
                usoCFDI: datos.usoCFDI,
                cp: datos.cp,
                regimen: datos.regimen,
                correo: datos.correo
            })
        });
        const result = await response.json();
        console.log('✅ Respuesta del Worker (AGREGAR FACTURACIÓN):', result);
        
        cerrarModalAgregarFacturacion();
        mostrarNotificacion('✅ Datos de facturación agregados correctamente');
        
        setTimeout(() => cargarFacturacionCliente(), 1500);
        
    } catch (error) {
        console.error('❌ Error al agregar facturación:', error);
        mostrarMensajeModalAgregar('error', '❌ Error al guardar los datos. Intenta de nuevo.');
    }
    
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-save"></i> Guardar';
}

function mostrarMensajeModalAgregar(tipo, mensaje) {
    const div = document.getElementById('modalAgregarFactMensaje');
    div.className = tipo === 'exito' ? 'mensaje-exito' : 'mensaje-error';
    div.innerHTML = mensaje;
    div.style.display = 'block';
}

// ============================================
// AGREGAR FACTURACIÓN (DESDE EL MODAL DE PAGO)
// ============================================

function abrirModalAgregarFacturacionDesdePago() {
    document.getElementById('modalAgregarFacturacionPago').classList.add('active');
    
    document.getElementById('agregarFactPagoNombre').value = clienteData ? clienteData.nombre : '';
    document.getElementById('agregarFactPagoRazonSocial').value = '';
    document.getElementById('agregarFactPagoRFC').value = '';
    document.getElementById('agregarFactPagoUsoCFDI').value = '';
    document.getElementById('agregarFactPagoCP').value = '';
    document.getElementById('agregarFactPagoRegimen').value = '';
    document.getElementById('agregarFactPagoCorreo').value = clienteData ? clienteData.correo : '';
    document.getElementById('modalAgregarFactPagoMensaje').style.display = 'none';
}

function cerrarModalAgregarFacturacionPago() {
    document.getElementById('modalAgregarFacturacionPago').classList.remove('active');
}

async function guardarNuevaFacturacionDesdePago() {
    const codigoCliente = sessionStorage.getItem('codigoCliente');
    if (!codigoCliente) {
        mostrarNotificacion('⚠️ Error: No se pudo identificar al cliente.');
        return;
    }
    
    const datos = {
        codigo: codigoCliente,
        nombre: document.getElementById('agregarFactPagoNombre').value.trim(),
        razonSocial: document.getElementById('agregarFactPagoRazonSocial').value.trim(),
        rfc: document.getElementById('agregarFactPagoRFC').value.trim(),
        usoCFDI: document.getElementById('agregarFactPagoUsoCFDI').value.trim(),
        cp: document.getElementById('agregarFactPagoCP').value.trim(),
        regimen: document.getElementById('agregarFactPagoRegimen').value.trim(),
        correo: document.getElementById('agregarFactPagoCorreo').value.trim()
    };
    
    if (!datos.razonSocial || !datos.rfc || !datos.usoCFDI || !datos.cp || !datos.regimen || !datos.correo) {
        mostrarMensajeModalAgregarPago('error', '⚠️ Todos los campos son obligatorios.');
        return;
    }
    
    const btn = document.querySelector('#modalAgregarFacturacionPago .btn-enviar');
    btn.disabled = true;
    btn.innerHTML = '<span class="loading-spinner"></span> Guardando...';
    
    try {
        console.log('📝 Enviando a Worker - AGREGAR FACTURACIÓN (desde pago)');
        console.log('📝 Datos:', datos);
        
        const response = await fetchAutenticado(`${WORKER_URL}/facturacion`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify({
                action: 'agregarFacturacion',
                codigo: datos.codigo,
                nombre: datos.nombre,
                razonSocial: datos.razonSocial,
                rfc: datos.rfc,
                usoCFDI: datos.usoCFDI,
                cp: datos.cp,
                regimen: datos.regimen,
                correo: datos.correo
            })
        });
        const result = await response.json();
        console.log('✅ Respuesta del Worker (AGREGAR FACTURACIÓN):', result);
        
        cerrarModalAgregarFacturacionPago();
        mostrarNotificacion('✅ Datos de facturación agregados correctamente');
        
        setTimeout(() => {
            cargarFacturacionCliente();
            setTimeout(() => actualizarSelectorFacturacion(), 500);
        }, 1500);
        
    } catch (error) {
        console.error('❌ Error al agregar facturación:', error);
        mostrarMensajeModalAgregarPago('error', '❌ Error al guardar los datos. Intenta de nuevo.');
    }
    
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-save"></i> Guardar';
}

function mostrarMensajeModalAgregarPago(tipo, mensaje) {
    const div = document.getElementById('modalAgregarFactPagoMensaje');
    div.className = tipo === 'exito' ? 'mensaje-exito' : 'mensaje-error';
    div.innerHTML = mensaje;
    div.style.display = 'block';
}

// ============================================
// CARGA DE DATOS DEL CLIENTE (Fase 0.1)
// ============================================
async function cargarDatosCliente(email) {
    try {
        const url = `${WORKER_URL}/leer?tipo=clientes`;
        const response = await fetchAutenticado(url);
        
        // La respuesta ahora es un JSON simple: { success: true, cliente: {...} }
        const data = await response.json();
        
        if (!data.success || !data.cliente) {
            console.error('❌ No se pudieron cargar los datos del cliente:', data.error);
            return;
        }
        
        const cliente = data.cliente;
        
        // Parsear los valores numéricos y booleanos
        const creditoHabilitadoRaw = String(cliente.creditoHabilitado || '').trim().toUpperCase();
        const creditoHabilitado = creditoHabilitadoRaw === 'SI' || creditoHabilitadoRaw === 'TRUE' || creditoHabilitadoRaw === 'VERDADERO';
        
        clienteData = {
            codigo: String(cliente.codigo || '').trim(),
            nombre: String(cliente.nombre || '').trim(),
            giro: String(cliente.giro || '').trim(),
            correo: String(cliente.correo || '').trim(),
            telefono: String(cliente.telefono || '').trim(),
            descuento: parseFloat(cliente.descuento) || 0,
            noCompras: parseInt(cliente.noCompras) || 0,
            montoCompras: parseFloat(cliente.montoCompras) || 0,
            creditoPendiente: parseFloat(cliente.creditoPendiente) || 0,
            creditoLiquidado: parseFloat(cliente.creditoLiquidado) || 0,
            sucursal: String(cliente.sucursal || '').trim(),
            fechaRegistro: String(cliente.fechaRegistro || '').trim(),
            creditoHabilitado: creditoHabilitado,
            limiteCreditoPeso: parseFloat(cliente.limiteCreditoPeso) || 0,
            limiteCreditoMonto: parseFloat(cliente.limiteCreditoMonto) || 0
        };
        
        clienteCreditoHabilitado = clienteData.creditoHabilitado;
        clienteLimiteCreditoPeso = clienteData.limiteCreditoPeso;
        clienteLimiteCreditoMonto = clienteData.limiteCreditoMonto;
        
        if (clienteData) {
            actualizarInfoCliente();
        } else {
            console.error('❌ Cliente no encontrado');
        }
        
    } catch (error) {
        console.error('❌ Error al cargar datos del cliente:', error);
    }
}

function actualizarInfoCliente() {
    if (!clienteData) return;
    
    document.getElementById('userNameDisplay').textContent = clienteData.nombre;
    document.getElementById('userEmailDisplay').textContent = clienteData.correo;
    document.getElementById('welcomeName').textContent = clienteData.nombre;
    document.getElementById('clienteCodigo').textContent = clienteData.codigo;
    document.getElementById('clienteDescuento').textContent = clienteData.descuento + '%';
}

// ============================================
// CARGA DE PRODUCTOS (con categoria e imagen + filtro Y)
// ============================================
async function cargarProductos() {
    try {
        console.log('📥 Cargando productos desde Google Sheets...');
        const url = `${WORKER_URL}/leer?tipo=productos`;
        const response = await fetchAutenticado(url);
        const text = await response.text();
        const jsonStr = text.substring(text.indexOf('(') + 1, text.lastIndexOf(')'));
        const data = JSON.parse(jsonStr);
        const rows = data.table.rows;
        
        console.log(`📊 Total de filas en la hoja: ${rows.length}`);
        
        productosGlobales = [];
        let filasSaltadas = 0;
        let sinCategoria = 0;
        
        for (let i = 0; i < rows.length; i++) {
            const values = rows[i].c.map(cell => cell ? cell.v : '');
            
            const clave = String(values[0] || '').trim();
            const nombre = String(values[1] || '').trim();
            
            // Saltar encabezados o filas inválidas
            if (!clave || !nombre || 
                clave.toLowerCase() === 'clave' || 
                clave.toLowerCase() === 'id' || 
                clave.toLowerCase() === 'código' ||
                clave.toLowerCase() === 'codigo' ||
                clave.toLowerCase() === 'sku' ||
                clave.toLowerCase() === 'producto' ||
                isNaN(parseFloat(clave))) {
                filasSaltadas++;
                continue;
            }
            
            const permitidoCondicion = String(values[21] || '').trim().toUpperCase();
            const permitido = permitidoCondicion === 'SI';
            
            // ⭐ Solo cargar productos activos (V = SI)
            if (!permitido) {
                filasSaltadas++;
                continue;
            }
            
            // ⭐ Solo cargar productos con categoría válida en Y
            const categoria = String(values[24] || '').trim();
            if (!categoria) {
                sinCategoria++;
                continue;
            }
            
            const descripcion = String(values[2] || '').trim();
            const precio = parseFloat(values[3]) || 0;
            const na = String(values[4] || '').trim();
            const precioCompra = parseFloat(values[5]) || 0;
            const descuentoPublico = parseFloat(values[9]) || 0;
            const descuentoTrabajador = parseFloat(values[10]) || 0;
            const descuentoArquitecto = parseFloat(values[11]) || 0;
            const descuentoConstructora = parseFloat(values[12]) || 0;
            const descuentoDistribuidor = parseFloat(values[13]) || 0;
            const pxv = String(values[14] || '').trim();
            const descuentoVolumenP = parseFloat(values[15]) || 0;
            const descuentoVolumenQ = parseFloat(values[16]) || 0;
            
            const pesoCondicionRaw = String(values[17] || '').trim().toUpperCase();
            const pesoCondicion = pesoCondicionRaw === 'SI' ? 'SI' : 'NO';
            const peso = parseFloat(values[18]) || 0;
            
            const minPiezasCondicion = String(values[19] || '').trim().toUpperCase();
            const minPiezas = parseFloat(values[20]) || 0;
            
            // ⭐ NUEVO: columnas Y (categoría) y Z (imagen)
            const imagen = String(values[25] || '').trim();
            
                                  // ⭐ NUEVO: columnas I (Vertiz) y X (Coacalco)
            const proveedorVertiz = String(values[8] || '').trim();
            const proveedorCoacalco = String(values[23] || '').trim();
            
            // ⭐ ETAPA 1: columnas AB (Marca) y AC (Proveedor 3)
            const marca = String(values[27] || '').trim();
            const proveedor3 = String(values[28] || '').trim();
            
                       // ⭐ ETAPA 7: columnas AD (precio compra proveedor 2) y AE (precio compra proveedor 3)
            const precioCompraProveedor2 = parseFloat(values[29]) || 0;
            const precioCompraProveedor3 = parseFloat(values[30]) || 0;
            
            // ⭐ ETAPA 9: columnas J, K, L, M, N (descuentos por giro)
            
            const requiereMinPiezas = minPiezasCondicion === 'SI';
            
                       productosGlobales.push({
                clave: clave,
                nombre: nombre,
                descripcion: descripcion,
                precio: precio,
                na: na,
                precioCompra: precioCompra,
                // ⭐ ETAPA 9: descuentos por giro (columnas J-N)
                descuentoPublico: descuentoPublico,               // J
                descuentoTrabajador: descuentoTrabajador,         // K
                descuentoArquitecto: descuentoArquitecto,         // L
                descuentoConstructora: descuentoConstructora,     // M
                descuentoDistribuidor: descuentoDistribuidor,     // N
                pxv: pxv,
                descuentoVolumenP: descuentoVolumenP,
                descuentoVolumenQ: descuentoVolumenQ,
                pesoCondicion: pesoCondicion,
                peso: peso,
                requiereMinPiezas: requiereMinPiezas,
                minPiezas: minPiezas,
                permitido: permitido,
                categoria: categoria,
                imagen: imagen || '',
                fichaTecnica: fichaTecnica, // ⭐ NUEVO: URL de la ficha técnica (columna W)           
                proveedorVertiz: proveedorVertiz,
                proveedorCoacalco: proveedorCoacalco,
                marca: marca,               // ⭐ NUEVO (Etapa 1)
                proveedor3: proveedor3,     // ⭐ NUEVO (Etapa 1)
                precioCompraProveedor2: precioCompraProveedor2,   // ⭐ Etapa 7
                precioCompraProveedor3: precioCompraProveedor3,   // ⭐ Etapa 7
                fila: i + 1
            });
        }
        
              console.log(`📦 Productos cargados: ${productosGlobales.length}`);
        console.log(`⏭️ Filas saltadas (inactivas/encabezados): ${filasSaltadas}`);
        console.log(`⚠️ Productos activos sin categoría (excluidos): ${sinCategoria}`);
        console.log(`📂 Categorías detectadas:`, [...new Set(productosGlobales.map(p => p.categoria))]);
        
        // ⭐ ETAPA 10C: Validar categorías huérfanas (en Y pero no en hoja Categorias)
        // (se ejecuta después de que cargarCategorias() ya corrió en el DOMContentLoaded)
        validarCategoriasHuerfanas();
        
    } catch (error) {
        console.error('❌ Error al cargar productos:', error);
    }
}

// ⭐ ETAPA 10C: Validar que todos los productos tengan una categoría que exista en la hoja Categorias
// Si un producto tiene una categoría (columna Y) que no está en el último nivel de ninguna fila
// de la hoja Categorias, se marca como "huérfana" y se advierte en consola.
// Los productos huérfanos NO se muestran en el menú jerárquico (porque no hay nodo para ellos),
// pero sí se pueden encontrar por búsqueda por texto.
function validarCategoriasHuerfanas() {
    if (!Array.isArray(categoriasGlobales) || categoriasGlobales.length === 0) {
        // Si aún no cargaron las categorías, no validar (se validará en el siguiente ciclo)
        return;
    }
    
    const ultimosNiveles = new Set(categoriasGlobales.map(c => c.ultimoNivel));
    const huerfanas = [];
    
    productosGlobales.forEach(p => {
        if (p.categoria && !ultimosNiveles.has(p.categoria)) {
            huerfanas.push({ clave: p.clave, nombre: p.nombre, categoria: p.categoria });
        }
    });
    
    if (huerfanas.length > 0) {
        console.warn(`⚠️ ETAPA 10C: ${huerfanas.length} producto(s) con categoría huérfana (no existe en hoja Categorias):`);
        huerfanas.forEach(h => console.warn(`   - [${h.clave}] ${h.nombre} → categoría "${h.categoria}"`));
        console.warn('   Estos productos NO se mostrarán en el menú jerárquico, solo por búsqueda por texto.');
    } else {
        console.log('✅ ETAPA 10C: Todas las categorías de productos existen en la hoja Categorias.');
    }
}

// ============================================
// CARGA DE PRECIOS ESPECIALES (Fase 0.4)
// ============================================
async function cargarPreciosEspeciales() {
    try {
        console.log('💰 Cargando precios especiales del cliente autenticado...');
        
        const url = `${WORKER_URL}/leer?tipo=precios-especiales`;
        const response = await fetchAutenticado(url);
        
        // La respuesta ahora es un JSON simple: { success: true, precios: [...] }
        const data = await response.json();
        
        if (!data.success) {
            console.error('❌ No se pudieron cargar los precios especiales:', data.error);
            preciosEspecialesGlobales = [];
            return;
        }
        
        preciosEspecialesGlobales = (data.precios || []).map(p => ({
            id: String(p.id || '').trim(),
            codigoCliente: String(p.codigoCliente || '').trim(),
            nombreCliente: String(p.nombreCliente || '').trim(),
            claveProducto: String(p.claveProducto || '').trim(),
            nombreProducto: String(p.nombreProducto || '').trim(),
            precioPersonalizado: parseFloat(p.precioPersonalizado) || 0,
            fechaRegistro: String(p.fechaRegistro || '').trim()
        }));
        
        console.log(`💰 Precios especiales cargados: ${preciosEspecialesGlobales.length}`);
        
    } catch (error) {
        console.error('❌ Error al cargar precios especiales:', error);
        preciosEspecialesGlobales = [];
    }
}
// ============================================
// ⭐ NUEVA FUNCIÓN (Etapa 1): Cargar condiciones de venta de proveedores
// ============================================
async function cargarCondicionesProveedor() {
    try {
        console.log('📥 Cargando condiciones de proveedores...');
        
        const url = `${WORKER_URL}/leer?tipo=condiciones-proveedor`;
        const response = await fetchAutenticado(url);
        const data = await response.json();
        
        if (!data.success) {
            console.error('❌ No se pudieron cargar las condiciones:', data.error);
            condicionesProveedorGlobales = [];
            return;
        }
        
        condicionesProveedorGlobales = (data.condiciones || []).map(c => ({
            proveedor: String(c.proveedor || '').trim(),
            pesoMaximo: (c.pesoMaximo === null || c.pesoMaximo === undefined) ? null : parseFloat(c.pesoMaximo),
            costoEnvio: (c.costoEnvio === null || c.costoEnvio === undefined) ? null : parseFloat(c.costoEnvio),
            montoEnvioGratis: (c.montoEnvioGratis === null || c.montoEnvioGratis === undefined) ? null : parseFloat(c.montoEnvioGratis),
            diasEntrega: parseInt(c.diasEntrega) || 1,
            localidades: Array.isArray(c.localidades) ? c.localidades.map(l => String(l).trim()).filter(Boolean) : []
        }));
        
               console.log(`📦 Condiciones proveedor cargadas: ${condicionesProveedorGlobales.length}`);
        
    } catch (error) {
        console.error('❌ Error al cargar condiciones de proveedores:', error);
        condicionesProveedorGlobales = [];
    }
}
// ============================================
// ⭐ ETAPA 10: Cargar categorías jerárquicas de la hoja Categorias
// ============================================
async function cargarCategorias() {
    try {
        const url = `${WORKER_URL}/leer?tipo=categorias`;
        const response = await fetchAutenticado(url);
        const data = await response.json();
        
        if (!data.success) {
            categoriasGlobales = [];
            return;
        }
        
        categoriasGlobales = (data.categorias || []).map(c => ({
            nivel1: String(c.nivel1 || '').trim(),
            nivel2: String(c.nivel2 || '').trim(),
            nivel3: String(c.nivel3 || '').trim(),
            nivel4: String(c.nivel4 || '').trim(),
            nivel5: String(c.nivel5 || '').trim(),
            nivel6: String(c.nivel6 || '').trim(),
            nivel7: String(c.nivel7 || '').trim(),
            ultimoNivel: String(c.ultimoNivel || '').trim()
        }));
        
    } catch (error) {
        categoriasGlobales = [];
    }
}

// ============================================
// CARGA DE DIRECCIONES DEL CLIENTE (Fase 0.2)
// ============================================
// ============================================
// CARGA DE DIRECCIONES DEL CLIENTE (Fase 0.2)
// ============================================
async function cargarDireccionesCliente() {
    try {
        console.log('📥 Cargando direcciones del cliente autenticado...');
        
        const url = `${WORKER_URL}/leer?tipo=direcciones`;
        const response = await fetchAutenticado(url);
        
        // La respuesta ahora es un JSON simple: { success: true, direcciones: [...] }
        const data = await response.json();
        
        if (!data.success) {
            console.error('❌ No se pudieron cargar las direcciones:', data.error);
            direccionesCliente = [];
            renderizarDirecciones();
            actualizarSelectorDirecciones();
            return;
        }
        
        // Mapear las direcciones al formato que usa el frontend
        direccionesCliente = (data.direcciones || []).map(d => ({
            fila: d.fila,
            codigo: String(d.codigo || '').trim(),
            nombre: String(d.nombre || '').trim() || 'Sin nombre',
            calle: String(d.calle || '').trim(),
            colonia: String(d.colonia || '').trim(),
            alcaldia: String(d.alcaldia || '').trim(),
            estado: String(d.estado || '').trim(),
            cp: String(d.cp || '').trim(),
            mapsUrl: String(d.mapsUrl || '').trim(),
            telefono: String(d.telefono || '').trim(),
            nombreRecibe: String(d.nombreRecibe || '').trim()
        }));
        
        console.log(`📦 Direcciones cargadas: ${direccionesCliente.length}`);
        renderizarDirecciones();
        actualizarSelectorDirecciones();
        
    } catch (error) {
        console.error('❌ Error al cargar direcciones:', error);
        direccionesCliente = [];
        renderizarDirecciones();
        actualizarSelectorDirecciones();
    }
}

function renderizarDirecciones() {
    const container = document.getElementById('direccionesContent');
    if (!container) return;
    
    if (direccionesCliente.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-map-marker-alt"></i>
                <h4>Sin direcciones registradas</h4>
                <p>Agrega una dirección desde el formulario de compra.</p>
            </div>
        `;
        return;
    }
    
       let html = `<div class="direcciones-grid">`;
    direccionesCliente.forEach((dir, index) => {
        html += `
            <div class="direccion-card" id="dir-card-${index}">
                <div class="direccion-header">
                    <h4><i class="fas fa-home"></i> ${escapeHtml(dir.nombre) || 'Sin nombre'} <span style="font-size:0.7rem;color:var(--text-gray);">(Fila ${dir.fila})</span></h4>
                    <div class="direccion-actions">
                        <button class="btn-editar" onclick="editarDireccion(${index})">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn-eliminar" onclick="eliminarDireccion(${index})">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </div>
                <div class="direccion-body">
                    <p><strong>Calle:</strong> ${escapeHtml(dir.calle) || '---'}</p>
                    <p><strong>Colonia:</strong> ${escapeHtml(dir.colonia) || '---'}</p>
                    <p><strong>Alcaldía/Municipio:</strong> ${escapeHtml(dir.alcaldia) || '---'}</p>
                    <p><strong>Estado:</strong> ${escapeHtml(dir.estado) || '---'}</p>
                    <p><strong>Código Postal:</strong> ${escapeHtml(dir.cp) || '---'}</p>
                    ${dir.mapsUrl ? `<p><strong>Google Maps:</strong> <a href="${escapeHtml(dir.mapsUrl)}" target="_blank">Ver mapa</a></p>` : ''}
                    <p><strong>Teléfono:</strong> ${escapeHtml(dir.telefono) || '---'}</p>
                    <p><strong>Recibe:</strong> ${escapeHtml(dir.nombreRecibe) || '---'}</p>
                </div>
            </div>
        `;
    });
    html += `</div>`;
    container.innerHTML = html;
}

function actualizarSelectorDirecciones() {
    const select = document.getElementById('direccionSelector');
    if (!select) return;
    
    select.innerHTML = '<option value="">-- Selecciona una dirección guardada --</option>';
    direccionesCliente.forEach((dir, index) => {
        const option = document.createElement('option');
        option.value = index;
        // ⭐ Solo mostrar el nombre de la dirección (sin calle, colonia, etc.)
        option.textContent = dir.nombre || `Dirección ${index + 1}`;
        select.appendChild(option);
    });
    select.value = '';
}

// ============================================
// EDITAR DIRECCIÓN
// ============================================

function editarDireccion(index) {
    const dir = direccionesCliente[index];
    if (!dir) {
        console.error('❌ Dirección no encontrada en índice:', index);
        return;
    }
    
    console.log('✏️ EDITANDO - Dirección:', dir.nombre);
    console.log('✏️ EDITANDO - Fila REAL:', dir.fila);
    
    document.getElementById('editDirIndex').value = index;
    document.getElementById('editDirFila').value = dir.fila;
    document.getElementById('editDirNombre').value = dir.nombre || '';
    document.getElementById('editDirCalle').value = dir.calle || '';
    document.getElementById('editDirColonia').value = dir.colonia || '';
    document.getElementById('editDirAlcaldia').value = dir.alcaldia || '';
    document.getElementById('editDirEstado').value = dir.estado || '';
    document.getElementById('editDirCP').value = dir.cp || '';
    document.getElementById('editDirMaps').value = dir.mapsUrl || '';
    document.getElementById('editDirTelefono').value = dir.telefono || '';
    document.getElementById('editDirNombreRecibe').value = dir.nombreRecibe || '';
    
    document.getElementById('modalEditarDireccion').classList.add('active');
}

function cerrarModalEditarDireccion() {
    document.getElementById('modalEditarDireccion').classList.remove('active');
}

async function guardarEdicionDireccion() {
    const index = parseInt(document.getElementById('editDirIndex').value);
    const dir = direccionesCliente[index];
    if (!dir) {
        mostrarNotificacion('❌ Error: No se encontró la dirección a editar.');
        return;
    }
    
    const fila = parseInt(document.getElementById('editDirFila').value);
    console.log('💾 GUARDANDO - Dirección:', dir.nombre);
    console.log('💾 GUARDANDO - Fila REAL a actualizar:', fila);
    
    const datosActualizados = {
        codigo: dir.codigo,
        nombre: document.getElementById('editDirNombre').value.trim(),
        calle: document.getElementById('editDirCalle').value.trim(),
        colonia: document.getElementById('editDirColonia').value.trim(),
        alcaldia: document.getElementById('editDirAlcaldia').value.trim(),
        estado: document.getElementById('editDirEstado').value.trim(),
        cp: document.getElementById('editDirCP').value.trim(),
        mapsUrl: document.getElementById('editDirMaps').value.trim(),
        telefono: document.getElementById('editDirTelefono').value.trim(),
        nombreRecibe: document.getElementById('editDirNombreRecibe').value.trim()
    };
    
    if (!datosActualizados.nombre || !datosActualizados.calle || !datosActualizados.colonia || 
        !datosActualizados.alcaldia || !datosActualizados.estado || !datosActualizados.cp || 
        !datosActualizados.telefono || !datosActualizados.nombreRecibe) {
        mostrarNotificacion('⚠️ Todos los campos son obligatorios excepto Google Maps.');
        return;
    }
    
    try {
        await actualizarDireccionEnSheets(fila, datosActualizados);
        
        direccionesCliente[index] = { ...dir, ...datosActualizados, fila: fila };
        renderizarDirecciones();
        actualizarSelectorDirecciones();
        cerrarModalEditarDireccion();
        mostrarNotificacion('✅ Dirección actualizada correctamente');
        
        setTimeout(() => cargarDireccionesCliente(), 1500);
        
    } catch (error) {
        console.error('❌ Error al actualizar dirección:', error);
        mostrarNotificacion('❌ Error al guardar los cambios. Intenta de nuevo.');
    }
}

// ============================================
// ELIMINAR DIRECCIÓN
// ============================================

async function eliminarDireccion(index) {
    const dir = direccionesCliente[index];
    if (!dir) {
        console.error('❌ Dirección no encontrada en índice:', index);
        return;
    }
    
    console.log('🗑️ ELIMINANDO - Dirección:', dir.nombre);
    console.log('🗑️ ELIMINANDO - Fila REAL:', dir.fila);
    
    if (!confirm(`¿Seguro que quieres eliminar "${dir.nombre}" (Fila ${dir.fila})?`)) return;
    
    try {
        await eliminarDireccionEnSheets(dir.fila);
        
        direccionesCliente.splice(index, 1);
        renderizarDirecciones();
        actualizarSelectorDirecciones();
        mostrarNotificacion('🗑️ Dirección eliminada correctamente');
        
        setTimeout(() => cargarDireccionesCliente(), 1500);
        
    } catch (error) {
        console.error('❌ Error al eliminar dirección:', error);
        mostrarNotificacion('❌ Error al eliminar la dirección.');
    }
}

// ============================================
// GUARDAR NUEVA DIRECCIÓN
// ============================================

async function guardarNuevaDireccion(datos) {
    try {
        const codigoCliente = sessionStorage.getItem('codigoCliente');
        if (!codigoCliente) {
            mostrarNotificacion('⚠️ Error: No se pudo identificar al cliente.');
            return false;
        }
        
        const nuevaDireccion = {
            codigo: codigoCliente,
            nombre: datos.nombre,
            calle: datos.calle,
            colonia: datos.colonia,
            alcaldia: datos.alcaldia,
            estado: datos.estado,
            cp: datos.cp,
            mapsUrl: datos.mapsUrl || '',
            telefono: datos.telefono,
            nombreRecibe: datos.nombreRecibe
        };
        
        await agregarDireccionEnSheets(nuevaDireccion);
        
        mostrarNotificacion('✅ Dirección guardada correctamente');
        await cargarDireccionesCliente();
        return true;
        
    } catch (error) {
        console.error('❌ Error al guardar dirección:', error);
        mostrarNotificacion('❌ Error al guardar la dirección');
        return false;
    }
}
// ============================================
// FUNCIONES DE BÚSQUEDA DE PRODUCTOS
// ============================================

// ============================================
// BÚSQUEDA DE PRODUCTOS (con categoría + imágenes)
// ============================================

function buscarProductos() {
    const query = document.getElementById('searchInput').value.toLowerCase().trim();
    const resultsDiv = document.getElementById('resultsContent');
    
    // Si no hay dirección seleccionada, no buscar
    if (!window.direccionInicialSeleccionada) {
        resultsDiv.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-map-marker-alt"></i>
                <h4>Primero selecciona tu dirección</h4>
                <p>Debes elegir una dirección de entrega antes de buscar productos.</p>
            </div>
        `;
        return;
    }
    
    // ⭐ ETAPA 2: Verificar que haya proveedores elegibles
    if (!window.proveedoresElegibles || window.proveedoresElegibles.length === 0) {
        resultsDiv.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-map-marker-slash"></i>
                <h4>No hay productos disponibles para tu localidad</h4>
                <p>No tenemos cobertura de proveedores para tu ubicación.</p>
            </div>
        `;
        return;
    }
    
        // ⭐ ETAPA 2: Filtrar productos por proveedor elegible
    let resultados = productosGlobales.filter(p => productoTieneProveedorElegible(p));
    
    // ⭐ ETAPA 6 (fix): Excluir productos incompatibles con Estucos/Adhesivos del carrito
    // (los que no pueden convivir con el grupo actual se ocultan de la lista)
    resultados = resultados.filter(p => productoEsCompatibleConCarrito(p));
    
    // Filtrar por categoría activa + query
    if (categoriaActiva) {
        resultados = resultados.filter(p => p.categoria === categoriaActiva);
    }
    
    if (query) {
        resultados = resultados.filter(p => 
            p.nombre.toLowerCase().includes(query) || 
            p.clave.toLowerCase().includes(query) ||
            p.descripcion.toLowerCase().includes(query)
        );
    }
    
    // ⭐ ETAPA 6: Filtrar por marca
    const filtroMarca = document.getElementById('filtroMarca');
    const marcaSeleccionada = filtroMarca ? filtroMarca.value : '';
    if (marcaSeleccionada) {
        resultados = resultados.filter(p => String(p.marca || '').trim() === marcaSeleccionada);
    }
    
    // ⭐ ETAPA 6: Ordenar por precio
    const filtroOrden = document.getElementById('filtroOrdenPrecio');
    const ordenSeleccionado = filtroOrden ? filtroOrden.value : '';
    if (ordenSeleccionado === 'precio_asc') {
        resultados.sort((a, b) => {
            const precioA = obtenerPrecioFinal(a).precio;
            const precioB = obtenerPrecioFinal(b).precio;
            return precioA - precioB;
        });
    } else if (ordenSeleccionado === 'precio_desc') {
        resultados.sort((a, b) => {
            const precioA = obtenerPrecioFinal(a).precio;
            const precioB = obtenerPrecioFinal(b).precio;
            return precioB - precioA;
        });
    }
    
    if (resultados.length === 0) {
        resultsDiv.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-search"></i>
                <h4>No se encontraron resultados</h4>
                <p>Intenta con otra palabra${categoriaActiva ? ', cambia de categoría' : ''}${marcaSeleccionada ? ', quita el filtro de marca' : ''} o contacta a tu asesor.</p>
            </div>
        `;
        return;
    }
    
        let html = `<div class="product-grid">`;
    resultados.forEach(producto => {
            // ⭐ ETAPA 9: Usar la nueva lógica para la tarjeta
        const cantidadParaDescuento = (producto.requiereMinPiezas && producto.minPiezas > 0)
            ? producto.minPiezas
            : 1;
        
        // Obtener proveedor elegible para este producto
        let provParaTarjeta = producto.proveedorVertiz || producto.proveedorCoacalco || producto.proveedor3 || '';
        const itemEnCarrito = carrito.find(i => i.clave === producto.clave && !i.esEnvio);
        if (itemEnCarrito && itemEnCarrito.proveedorElegido) {
            provParaTarjeta = itemEnCarrito.proveedorElegido;
        }
        
        const precioFinal = obtenerPrecioFinal(producto, provParaTarjeta);
        const descuento = calcularDescuentoProducto(producto, cantidadParaDescuento, provParaTarjeta);
        
        const precioConDescuento = precioFinal.precio;   // ⭐ ya es el precio del cliente
        const precioConIva = precioConDescuento * 1.16;
        const precioBaseConIva = producto.precio * 1.16;
        const hayDescuento = precioConIva < precioBaseConIva - 0.01;
        
        let etiquetaMinPiezas = '';
        if (producto.requiereMinPiezas && producto.minPiezas > 0) {
            etiquetaMinPiezas = `<span class="tag-peso" style="background:#fef3c7;color:#92400e;">📦 Mínimo: ${producto.minPiezas} piezas</span>`;
        }
        
        let etiquetaPXV = '';
        if (producto.pxv === 'PXV' && producto.pesoCondicion === 'SI') {
            let infoVolumen = '';
            if (producto.descuentoVolumenP > 0 || producto.descuentoVolumenQ > 0) {
                let partes = [];
                if (producto.descuentoVolumenP > 0) partes.push(`+${producto.descuentoVolumenP}% (150 und / 3T)`);
                if (producto.descuentoVolumenQ > 0) partes.push(`+${producto.descuentoVolumenQ}% (250 und / 5T)`);
                infoVolumen = ` - ${partes.join(' | ')}`;
            }
            etiquetaPXV = `<span class="tag-pxv">📦 Descuento por Volumen${infoVolumen}</span>`;
        }
        
        // ⭐ Imagen del producto
        let imagenHtml = '';
        if (producto.imagen) {
            imagenHtml = `
                <div style="width:100%; height:120px; margin-bottom:0.5rem; display:flex; align-items:center; justify-content:center; overflow:hidden; border-radius:8px; background:#f8f9fa;">
                    <img src="${escapeHtml(producto.imagen)}" alt="${escapeHtml(producto.nombre)}" 
                         style="max-width:100%; max-height:100%; object-fit:contain;"
                         onerror="this.style.display='none'; this.parentElement.innerHTML='<i class=\\'fas fa-image\\' style=\\'font-size:2rem; color:#cbd5e1;\\'></i>';">
                </div>
            `;
        } else {
            imagenHtml = `
                <div style="width:100%; height:120px; margin-bottom:0.5rem; display:flex; align-items:center; justify-content:center; background:#f8f9fa; border-radius:8px;">
                    <i class="fas fa-image" style="font-size:2rem; color:#cbd5e1;"></i>
                </div>
            `;
        }
        
        // ⭐ Botón de Ficha Técnica (solo si el producto tiene enlace en la columna W)
        let botonFichaHtml = '';
        if (producto.fichaTecnica) {
            botonFichaHtml = `
                <a href="${escapeHtml(producto.fichaTecnica)}" target="_blank" class="btn-ficha" style="flex: 1; background: #e2e8f0; color: var(--primary-dark); border: none; padding: 0.6rem 1rem; border-radius: 8px; font-weight: 600; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; font-size: 0.85rem; transition: all 0.3s;">
                    <i class="fas fa-file-pdf" style="color: #dc2626;"></i> Ficha
                </a>
            `;
        }
        
        html += `
            <div class="product-card">
                ${imagenHtml}
                ${producto.pxv === 'PXV' && producto.pesoCondicion === 'SI' ? etiquetaPXV : ''}
                ${etiquetaMinPiezas}
                <h4>${escapeHtml(producto.nombre)}</h4>
                <p class="descripcion">${escapeHtml(producto.descripcion) || 'Sin descripción'}</p>
                <p class="precio">
                    ${formatoMexicano(precioConIva)}
                    ${hayDescuento ? `<span class="precio-tachado">${formatoMexicano(precioBaseConIva)}</span>` : ''}
                </p>
                <small class="precio-iva">IVA incluido</small>
                
                <div style="display: flex; gap: 0.5rem; margin-top: 0.8rem;">
                    <button class="btn-agregar" style="flex: 1;" onclick="agregarAlCarrito('${escapeHtml(producto.clave)}')">
                        <i class="fas fa-plus"></i> Agregar
                    </button>
                    ${botonFichaHtml}
                </div>
            </div>
        `;
    });
    html += `</div>`;
    resultsDiv.innerHTML = html;
}
function limpiarBusqueda() {
    document.getElementById('searchInput').value = '';
    // ⭐ ETAPA 6 (fix): Resetear filtro de marca según la categoría activa
    const filtroMarca = document.getElementById('filtroMarca');
    if (filtroMarca) filtroMarca.value = '';
    const filtroOrden = document.getElementById('filtroOrdenPrecio');
    if (filtroOrden) filtroOrden.value = '';
    renderizarFiltrosMarca();
    buscarProductos();
}

// ============================================
// PRECIOS Y DESCUENTOS (CON PRECIOS ESPECIALES)
// ============================================

// ⭐ ETAPA 9: obtenerPrecioFinal ahora usa la nueva lógica (precio especial > columna E > descuento base)
// Acepta el proveedor elegido para saber qué precio de compra usar (F, AD o AE).
function obtenerPrecioFinal(producto, proveedorElegido) {
    if (!producto) {
        return {
            precio: 0,
            personalizado: false,
            descuentoAplicado: 0,
            precioBase: 0,
            descuentoMonto: 0,
            tipoCalculo: 'sin_producto'
        };
    }
    
    // Si no se pasa proveedor, intentar obtenerlo del carrito (si existe) o del primer proveedor del producto
    let prov = proveedorElegido;
    if (!prov) {
        const itemEnCarrito = carrito.find(i => i.clave === producto.clave && !i.esEnvio);
        if (itemEnCarrito && itemEnCarrito.proveedorElegido) {
            prov = itemEnCarrito.proveedorElegido;
        } else {
            prov = producto.proveedorVertiz || producto.proveedorCoacalco || producto.proveedor3 || '';
        }
    }
    
    const calc = calcularPrecioClienteFrontend(producto, 1, prov);
    
    return {
        precio: calc.precioCliente,
        personalizado: calc.personalizado,
        descuentoAplicado: calc.descuentoPorcentaje,
        precioBase: calc.precioBase,
        descuentoMonto: calc.descuentoMonto,
        tipoCalculo: calc.tipoCalculo
    };
}

// ⭐ ETAPA 9: calcularDescuentoProducto ahora usa la nueva lógica
// Acepta el proveedor elegido para saber qué precio de compra usar (F, AD o AE).
function calcularDescuentoProducto(producto, cantidad, proveedorElegido) {
    if (!producto) return 0;
    
    let prov = proveedorElegido;
    if (!prov) {
        const itemEnCarrito = carrito.find(i => i.clave === producto.clave && !i.esEnvio);
        if (itemEnCarrito && itemEnCarrito.proveedorElegido) {
            prov = itemEnCarrito.proveedorElegido;
        } else {
            prov = producto.proveedorVertiz || producto.proveedorCoacalco || producto.proveedor3 || '';
        }
    }
    
    const calc = calcularPrecioClienteFrontend(producto, cantidad, prov);
    return calc.descuentoPorcentaje;
}

// ============================================
// VERIFICACIÓN DE CRÉDITO DISPONIBLE
// ============================================

function verificarCreditoDisponible() {
    console.log('🔍 Verificando crédito disponible...');
    console.log('💳 Cliente crédito habilitado:', clienteCreditoHabilitado);
    console.log('⚖️ Límite crédito peso:', clienteLimiteCreditoPeso);
    console.log('💰 Límite crédito monto:', clienteLimiteCreditoMonto);
    
    const tieneCreditosPendientes = creditosPendientes && creditosPendientes.length > 0;
    if (tieneCreditosPendientes) {
        const totalPendiente = creditosPendientes.reduce((sum, v) => sum + (v.saldoPendiente || v.total || 0), 0);
        console.log(`⚠️ Cliente tiene créditos pendientes: ${formatoMexicano(totalPendiente)}`);
        
        return {
            puedeCredito: false,
            tipo: 'creditos_pendientes',
            mensaje: `⚠️ Tienes créditos pendientes por ${formatoMexicano(totalPendiente)}. Debes liquidarlos antes de solicitar un nuevo crédito.`,
            pesoTotal: 0,
            montoCredito: 0,
            montoPago: carrito.reduce((sum, item) => sum + item.importe, 0),
            productosCredito: [],
            productosPago: carrito,
            excedeLimite: true,
            puedeUsarCredito: false,
            montoExcedente: 0
        };
    }
    
    const productosConPeso = carrito.filter(item => {
        const producto = productosGlobales.find(p => p.clave === item.clave);
        return producto && producto.pesoCondicion === 'SI' && producto.peso > 0;
    });
    
    const productosSinPeso = carrito.filter(item => {
        const producto = productosGlobales.find(p => p.clave === item.clave);
        return producto && (producto.pesoCondicion !== 'SI' || producto.peso === 0);
    });
    
    console.log(`📊 Productos con peso: ${productosConPeso.length}`);
    console.log(`📊 Productos sin peso: ${productosSinPeso.length}`);
    
    let pesoTotal = 0;
    productosConPeso.forEach(item => {
        const producto = productosGlobales.find(p => p.clave === item.clave);
        if (producto) {
            pesoTotal += producto.peso * item.cantidad;
        }
    });
    
    let montoSinPeso = 0;
    productosSinPeso.forEach(item => {
        const producto = productosGlobales.find(p => p.clave === item.clave);
        if (producto) {
            const precioFinal = obtenerPrecioFinal(producto);
            const descuento = calcularDescuentoProducto(producto, item.cantidad);
            const importe = precioFinal.precio * item.cantidad * (1 - descuento / 100);
            montoSinPeso += importe;
        }
    });
    
    let montoConPeso = 0;
    productosConPeso.forEach(item => {
        const producto = productosGlobales.find(p => p.clave === item.clave);
        if (producto) {
            const precioFinal = obtenerPrecioFinal(producto);
            const descuento = calcularDescuentoProducto(producto, item.cantidad);
            const importe = precioFinal.precio * item.cantidad * (1 - descuento / 100);
            montoConPeso += importe;
        }
    });
    
       // ⭐ FIX: totalGeneral debe ser el TOTAL con IVA, no el subtotal
    const subtotalGeneral = montoConPeso + montoSinPeso;
    const totalGeneral = subtotalGeneral * 1.16;
    
    console.log(`⚖️ Peso total (con peso): ${pesoTotal.toFixed(2)} kg`);
    console.log(`💰 Monto productos con peso: ${formatoMexicano(montoConPeso)}`);
    console.log(`💰 Monto productos sin peso: ${formatoMexicano(montoSinPeso)}`);
    console.log(`💰 Total general: ${formatoMexicano(totalGeneral)}`);
    
    const hayProductosConPeso = productosConPeso.length > 0;
    const hayProductosSinPeso = productosSinPeso.length > 0;
    
    if (carrito.length === 0) {
        return {
            puedeCredito: false,
            tipo: 'sin_productos',
            mensaje: '⚠️ No hay productos en el carrito.',
            pesoTotal: 0,
            montoCredito: 0,
            montoPago: 0,
            productosCredito: [],
            productosPago: [],
            excedeLimite: false,
            puedeUsarCredito: false,
            montoExcedente: 0
        };
    }
    
    if (!clienteCreditoHabilitado) {
        return {
            puedeCredito: false,
            tipo: 'no_habilitado',
            mensaje: '⚠️ El crédito no está habilitado para este cliente.',
            pesoTotal: 0,
            montoCredito: 0,
            montoPago: totalGeneral,
            productosCredito: [],
            productosPago: carrito,
            excedeLimite: true,
            puedeUsarCredito: false,
            montoExcedente: totalGeneral
        };
    }
    
    if (hayProductosConPeso && !hayProductosSinPeso) {
        console.log('📦 Caso: Solo productos con peso');
        
        if (pesoTotal <= clienteLimiteCreditoPeso) {
            return {
                puedeCredito: true,
                tipo: 'credito_total',
                mensaje: `✅ Todos los productos van a crédito. Peso total: ${pesoTotal.toFixed(2)} kg (límite: ${clienteLimiteCreditoPeso} kg)`,
                pesoTotal: pesoTotal,
                montoCredito: totalGeneral,
                montoPago: 0,
                productosCredito: carrito,
                productosPago: [],
                excedeLimite: false,
                puedeUsarCredito: true,
                montoExcedente: 0
            };
        } else {
            const pesoExcedente = pesoTotal - clienteLimiteCreditoPeso;
            let pesoAcumulado = 0;
            let productosPago = [];
            let productosCredito = [];
            let montoPago = 0;
            let montoCredito = 0;
            
            const productosOrdenados = [...productosConPeso].sort((a, b) => {
                const prodA = productosGlobales.find(p => p.clave === a.clave);
                const prodB = productosGlobales.find(p => p.clave === b.clave);
                return (prodB ? prodB.peso * b.cantidad : 0) - (prodA ? prodA.peso * a.cantidad : 0);
            });
            
            for (const item of productosOrdenados) {
                const producto = productosGlobales.find(p => p.clave === item.clave);
                if (!producto) continue;
                
                const pesoItem = producto.peso * item.cantidad;
                const precioFinal = obtenerPrecioFinal(producto);
                const descuento = calcularDescuentoProducto(producto, item.cantidad);
                const importe = precioFinal.precio * item.cantidad * (1 - descuento / 100);
                
                if (pesoAcumulado + pesoItem <= pesoExcedente) {
                    productosPago.push(item);
                    montoPago += importe;
                    pesoAcumulado += pesoItem;
                } else {
                    const pesoRestante = pesoExcedente - pesoAcumulado;
                    if (pesoRestante > 0 && pesoItem > 0) {
                        const cantidadPago = pesoRestante / producto.peso;
                        const cantidadCredito = item.cantidad - cantidadPago;
                        
                        if (cantidadPago > 0) {
                            const importePago = precioFinal.precio * cantidadPago * (1 - descuento / 100);
                            productosPago.push({
                                ...item,
                                cantidad: cantidadPago,
                                _parcial: true
                            });
                            montoPago += importePago;
                        }
                        
                        if (cantidadCredito > 0) {
                            const importeCredito = precioFinal.precio * cantidadCredito * (1 - descuento / 100);
                            productosCredito.push({
                                ...item,
                                cantidad: cantidadCredito,
                                _parcial: true
                            });
                            montoCredito += importeCredito;
                        }
                    }
                    pesoAcumulado = pesoExcedente;
                }
            }
            
            for (const item of productosConPeso) {
                if (!productosPago.some(p => p.clave === item.clave && p._parcial === true) && 
                    !productosPago.some(p => p.clave === item.clave && p._parcial !== true)) {
                    const producto = productosGlobales.find(p => p.clave === item.clave);
                    if (!producto) continue;
                    
                    const precioFinal = obtenerPrecioFinal(producto);
                    const descuento = calcularDescuentoProducto(producto, item.cantidad);
                    const importe = precioFinal.precio * item.cantidad * (1 - descuento / 100);
                    
                    const yaProcesado = productosPago.some(p => p.clave === item.clave) || 
                                       productosCredito.some(p => p.clave === item.clave);
                    
                    if (!yaProcesado) {
                        productosCredito.push(item);
                        montoCredito += importe;
                    }
                }
            }
            
                        // ⭐ Fase 1B: Calcular excedente y crédito sobre el TOTAL (con IVA)
            const subtotalParcialPeso = montoPago + montoCredito;
            const factorIvaPeso = subtotalParcialPeso > 0 ? (totalGeneral / subtotalParcialPeso) : 1.16;
            const montoPagoConIvaPeso = montoPago * factorIvaPeso;
            const montoCreditoConIvaPeso = montoCredito * factorIvaPeso;

            return {
                puedeCredito: true,
                tipo: 'credito_parcial',
                mensaje: `⚠️ Excedes el límite de crédito. ${formatoMexicano(montoPagoConIvaPeso)} deben pagarse. El resto va a crédito.`,
                pesoTotal: pesoTotal,
                pesoExcedente: pesoExcedente,
                montoCredito: montoCreditoConIvaPeso,
                montoPago: montoPagoConIvaPeso,
                productosCredito: productosCredito,
                productosPago: productosPago,
                excedeLimite: true,
                puedeUsarCredito: true,
                montoExcedente: montoPagoConIvaPeso
            };
        }
    }
    
    if (!hayProductosConPeso && hayProductosSinPeso) {
        console.log('📦 Caso: Solo productos sin peso');
        
        if (montoSinPeso <= clienteLimiteCreditoMonto) {
            return {
                puedeCredito: true,
                tipo: 'credito_total',
                mensaje: `✅ Todos los productos van a crédito. Monto: ${formatoMexicano(montoSinPeso)} (límite: ${formatoMexicano(clienteLimiteCreditoMonto)})`,
                pesoTotal: 0,
                montoCredito: montoSinPeso,
                montoPago: 0,
                productosCredito: carrito,
                productosPago: [],
                excedeLimite: false,
                puedeUsarCredito: true,
                montoExcedente: 0
            };
        } else {
            const montoExcedente = montoSinPeso - clienteLimiteCreditoMonto;
            let montoAcumulado = 0;
            let productosPago = [];
            let productosCredito = [];
            let montoPago = 0;
            let montoCredito = 0;
            
            const productosOrdenados = [...productosSinPeso].sort((a, b) => {
                const prodA = productosGlobales.find(p => p.clave === a.clave);
                const prodB = productosGlobales.find(p => p.clave === b.clave);
                const precioA = prodA ? prodA.precio * a.cantidad : 0;
                const precioB = prodB ? prodB.precio * b.cantidad : 0;
                return precioB - precioA;
            });
            
            for (const item of productosOrdenados) {
                const producto = productosGlobales.find(p => p.clave === item.clave);
                if (!producto) continue;
                
                const precioFinal = obtenerPrecioFinal(producto);
                const descuento = calcularDescuentoProducto(producto, item.cantidad);
                const importe = precioFinal.precio * item.cantidad * (1 - descuento / 100);
                
                if (montoAcumulado + importe <= montoExcedente) {
                    productosPago.push(item);
                    montoPago += importe;
                    montoAcumulado += importe;
                } else {
                    const montoRestante = montoExcedente - montoAcumulado;
                    if (montoRestante > 0 && importe > 0) {
                        const cantidadPago = montoRestante / (precioFinal.precio * (1 - descuento / 100));
                        const cantidadCredito = item.cantidad - cantidadPago;
                        
                        if (cantidadPago > 0) {
                            const importePago = precioFinal.precio * cantidadPago * (1 - descuento / 100);
                            productosPago.push({
                                ...item,
                                cantidad: cantidadPago,
                                _parcial: true
                            });
                            montoPago += importePago;
                        }
                        
                        if (cantidadCredito > 0) {
                            const importeCredito = precioFinal.precio * cantidadCredito * (1 - descuento / 100);
                            productosCredito.push({
                                ...item,
                                cantidad: cantidadCredito,
                                _parcial: true
                            });
                            montoCredito += importeCredito;
                        }
                    }
                    montoAcumulado = montoExcedente;
                }
            }
            
            for (const item of productosSinPeso) {
                if (!productosPago.some(p => p.clave === item.clave && p._parcial === true) && 
                    !productosPago.some(p => p.clave === item.clave && p._parcial !== true)) {
                    const producto = productosGlobales.find(p => p.clave === item.clave);
                    if (!producto) continue;
                    
                    const precioFinal = obtenerPrecioFinal(producto);
                    const descuento = calcularDescuentoProducto(producto, item.cantidad);
                    const importe = precioFinal.precio * item.cantidad * (1 - descuento / 100);
                    
                    const yaProcesado = productosPago.some(p => p.clave === item.clave) || 
                                       productosCredito.some(p => p.clave === item.clave);
                    
                    if (!yaProcesado) {
                        productosCredito.push(item);
                        montoCredito += importe;
                    }
                }
            }
            
                        // ⭐ Fase 1B: Calcular excedente y crédito sobre el TOTAL (con IVA), no sobre el subtotal
            const subtotalParcial = montoPago + montoCredito;
            const factorIva = subtotalParcial > 0 ? (totalGeneral / subtotalParcial) : 1.16;
            const montoPagoConIva = montoPago * factorIva;
            const montoCreditoConIva = montoCredito * factorIva;

            return {
                puedeCredito: true,
                tipo: 'credito_parcial',
                mensaje: `⚠️ Excedes el límite de crédito. ${formatoMexicano(montoPagoConIva)} deben pagarse. El resto va a crédito.`,
                pesoTotal: pesoTotal,
                pesoExcedente: pesoExcedente,
                montoCredito: montoCreditoConIva,   // <-- Con IVA
                montoPago: montoPagoConIva,         // <-- Con IVA
                productosCredito: productosCredito,
                productosPago: productosPago,
                excedeLimite: true,
                puedeUsarCredito: true,
                montoExcedente: montoPagoConIva     // <-- Con IVA
            };
        }
    }
    
    if (hayProductosConPeso && hayProductosSinPeso) {
        console.log('📦 Caso: Productos mixtos');
        
        const pesoCumple = pesoTotal <= clienteLimiteCreditoPeso;
        const montoCumple = montoSinPeso <= clienteLimiteCreditoMonto;
        
        if (pesoCumple && montoCumple) {
            return {
                puedeCredito: true,
                tipo: 'credito_total',
                mensaje: `✅ Todos los productos van a crédito. Peso: ${pesoTotal.toFixed(2)} kg, Monto: ${formatoMexicano(montoSinPeso)}`,
                pesoTotal: pesoTotal,
                montoCredito: totalGeneral,
                montoPago: 0,
                productosCredito: carrito,
                productosPago: [],
                excedeLimite: false,
                puedeUsarCredito: true,
                montoExcedente: 0
            };
        } else {
            let productosPago = [];
            let productosCredito = [];
            let montoPago = 0;
            let montoCredito = 0;
            
            if (!pesoCumple) {
                const pesoExcedenteTotal = pesoTotal - clienteLimiteCreditoPeso;
                let pesoAcumulado = 0;
                
                const prodPesoOrdenados = [...productosConPeso].sort((a, b) => {
                    const prodA = productosGlobales.find(p => p.clave === a.clave);
                    const prodB = productosGlobales.find(p => p.clave === b.clave);
                    return (prodB ? prodB.peso * b.cantidad : 0) - (prodA ? prodA.peso * a.cantidad : 0);
                });
                
                for (const item of prodPesoOrdenados) {
                    const producto = productosGlobales.find(p => p.clave === item.clave);
                    if (!producto) continue;
                    
                    const pesoItem = producto.peso * item.cantidad;
                    const precioFinal = obtenerPrecioFinal(producto);
                    const descuento = calcularDescuentoProducto(producto, item.cantidad);
                    const importe = precioFinal.precio * item.cantidad * (1 - descuento / 100);
                    
                    if (pesoAcumulado + pesoItem <= pesoExcedenteTotal) {
                        productosPago.push(item);
                        montoPago += importe;
                        pesoAcumulado += pesoItem;
                    } else {
                        const pesoRestante = pesoExcedenteTotal - pesoAcumulado;
                        if (pesoRestante > 0 && pesoItem > 0) {
                            const cantidadPago = pesoRestante / producto.peso;
                            const cantidadCredito = item.cantidad - cantidadPago;
                            
                            if (cantidadPago > 0) {
                                const importePago = precioFinal.precio * cantidadPago * (1 - descuento / 100);
                                productosPago.push({
                                    ...item,
                                    cantidad: cantidadPago,
                                    _parcial: true
                                });
                                montoPago += importePago;
                            }
                            
                            if (cantidadCredito > 0) {
                                const importeCredito = precioFinal.precio * cantidadCredito * (1 - descuento / 100);
                                productosCredito.push({
                                    ...item,
                                    cantidad: cantidadCredito,
                                    _parcial: true
                                });
                                montoCredito += importeCredito;
                            }
                        }
                        pesoAcumulado = pesoExcedenteTotal;
                    }
                }
            }
            
            if (!montoCumple) {
                const montoExcedenteTotal = montoSinPeso - clienteLimiteCreditoMonto;
                let montoAcumulado = 0;
                
                const prodSinPesoOrdenados = [...productosSinPeso].sort((a, b) => {
                    const prodA = productosGlobales.find(p => p.clave === a.clave);
                    const prodB = productosGlobales.find(p => p.clave === b.clave);
                    const precioA = prodA ? prodA.precio * a.cantidad : 0;
                    const precioB = prodB ? prodB.precio * b.cantidad : 0;
                    return precioB - precioA;
                });
                
                for (const item of prodSinPesoOrdenados) {
                    if (productosPago.some(p => p.clave === item.clave) || 
                        productosCredito.some(p => p.clave === item.clave)) continue;
                    
                    const producto = productosGlobales.find(p => p.clave === item.clave);
                    if (!producto) continue;
                    
                    const precioFinal = obtenerPrecioFinal(producto);
                    const descuento = calcularDescuentoProducto(producto, item.cantidad);
                    const importe = precioFinal.precio * item.cantidad * (1 - descuento / 100);
                    
                    if (montoAcumulado + importe <= montoExcedenteTotal) {
                        productosPago.push(item);
                        montoPago += importe;
                        montoAcumulado += importe;
                    } else {
                        const montoRestante = montoExcedenteTotal - montoAcumulado;
                        if (montoRestante > 0 && importe > 0) {
                            const cantidadPago = montoRestante / (precioFinal.precio * (1 - descuento / 100));
                            const cantidadCredito = item.cantidad - cantidadPago;
                            
                            if (cantidadPago > 0) {
                                const importePago = precioFinal.precio * cantidadPago * (1 - descuento / 100);
                                productosPago.push({
                                    ...item,
                                    cantidad: cantidadPago,
                                    _parcial: true
                                });
                                montoPago += importePago;
                            }
                            
                            if (cantidadCredito > 0) {
                                const importeCredito = precioFinal.precio * cantidadCredito * (1 - descuento / 100);
                                productosCredito.push({
                                    ...item,
                                    cantidad: cantidadCredito,
                                    _parcial: true
                                });
                                montoCredito += importeCredito;
                            }
                        }
                        montoAcumulado = montoExcedenteTotal;
                    }
                }
            }
            
            for (const item of carrito) {
                if (!productosPago.some(p => p.clave === item.clave && p._parcial === true) && 
                    !productosPago.some(p => p.clave === item.clave && p._parcial !== true) &&
                    !productosCredito.some(p => p.clave === item.clave && p._parcial === true) &&
                    !productosCredito.some(p => p.clave === item.clave && p._parcial !== true)) {
                    const producto = productosGlobales.find(p => p.clave === item.clave);
                    if (!producto) continue;
                    
                    const precioFinal = obtenerPrecioFinal(producto);
                    const descuento = calcularDescuentoProducto(producto, item.cantidad);
                    const importe = precioFinal.precio * item.cantidad * (1 - descuento / 100);
                    
                    productosCredito.push(item);
                    montoCredito += importe;
                }
            }
            
                        // ⭐ Fase 1B: Calcular excedente y crédito sobre el TOTAL (con IVA), no sobre el subtotal
            const subtotalParcial = montoPago + montoCredito;
            const factorIva = subtotalParcial > 0 ? (totalGeneral / subtotalParcial) : 1.16;
            const montoPagoConIva = montoPago * factorIva;
            const montoCreditoConIva = montoCredito * factorIva;

            return {
                puedeCredito: true,
                tipo: 'credito_parcial',
                mensaje: `⚠️ Excedes el límite de crédito. ${formatoMexicano(montoPagoConIva)} deben pagarse. El resto va a crédito.`,
                pesoTotal: pesoTotal,
                montoCredito: montoCreditoConIva,   // <-- Con IVA
                montoPago: montoPagoConIva,         // <-- Con IVA
                productosCredito: productosCredito,
                productosPago: productosPago,
                excedeLimite: true,
                puedeUsarCredito: true,
                montoExcedente: montoPagoConIva     // <-- Con IVA
            };
        }
    }
    
    return {
        puedeCredito: false,
        tipo: 'sin_productos',
        mensaje: '⚠️ No hay productos en el carrito.',
        pesoTotal: 0,
        montoCredito: 0,
        montoPago: 0,
        productosCredito: [],
        productosPago: [],
        excedeLimite: false,
        puedeUsarCredito: false,
        montoExcedente: 0
    };
}

// ============================================
// CARRITO
// ============================================

function agregarAlCarrito(clave) {
    const producto = productosGlobales.find(p => p.clave === clave);
    if (!producto) {
        mostrarNotificacion('❌ Producto no encontrado');
        return;
    }
    
    if (!producto.permitido) {
        mostrarNotificacion('🚫 Este producto no está disponible para venta en este momento.');
        return;
    }
    
    // ⭐ ETAPA 6 (fix): Validación defensiva de compatibilidad
    // (si el producto ya no es compatible porque el carrito cambió, no se agrega)
    if (!productoEsCompatibleConCarrito(producto)) {
        // No mostrar mensaje (el producto ya no debería estar visible)
        console.warn('Producto incompatible con el carrito actual');
        return;
    }
    
    if (producto.requiereMinPiezas && producto.minPiezas > 0) {
        const existente = carrito.find(item => item.clave === clave);
        const cantidadActual = existente ? existente.cantidad : 0;
        const nuevaCantidad = cantidadActual + 1;
        
        if (nuevaCantidad < producto.minPiezas) {
            mostrarNotificacion(`ℹ️ Este producto requiere mínimo ${producto.minPiezas} piezas para completar la compra.`);
        }
    }
    
    const existente = carrito.find(item => item.clave === clave);
    
    if (existente) {
        existente.cantidad += 1;
        actualizarItemCarrito(existente);
               } else {
        // ⭐ ETAPA 9: Calcular proveedor primero, luego precio
        const proveedorElegido = seleccionarProveedorParaProducto(producto, carrito);
        const precioFinal = obtenerPrecioFinal(producto, proveedorElegido);
        const descuento = calcularDescuentoProducto(producto, 1, proveedorElegido);
        
        // ⭐ ETAPA 9: El importe ahora se calcula con el precio del cliente (no con D × (1 - desc))
        const precioConDescuento = precioFinal.precio;
        
               carrito.push({
            clave: producto.clave,
            nombre: producto.nombre,
            descripcion: producto.descripcion,
            precio: precioFinal.precio,
            precioBase: precioFinal.precioBase,           // ⭐ ETAPA 9
            descuentoMonto: precioFinal.descuentoMonto,   // ⭐ ETAPA 9
            tipoCalculo: precioFinal.tipoCalculo,         // ⭐ ETAPA 9
            precioCompra: producto.precioCompra,
            cantidad: 1,
            descuento: descuento,
            importe: precioConDescuento,
            personalizado: precioFinal.personalizado,
            pesoCondicion: producto.pesoCondicion,
            peso: producto.peso,
            requiereMinPiezas: producto.requiereMinPiezas,
            minPiezas: producto.minPiezas,
            pxv: producto.pxv,
            descuentoVolumenP: producto.descuentoVolumenP,
            descuentoVolumenQ: producto.descuentoVolumenQ,
            proveedorElegido: proveedorElegido
        });
    }
    
        // ⭐ ETAPA 4: Sincronizar línea de envío
    carrito = sincronizarLineaEnvio(carrito);
    
    renderizarCarrito();
    mostrarNotificacion('✅ Producto agregado al carrito');
}

function actualizarItemCarrito(item) {
    const producto = productosGlobales.find(p => p.clave === item.clave);
    if (!producto) return;
    
    // ⭐ ETAPA 9: Usar el proveedor del item para el cálculo
    const proveedorItem = item.proveedorElegido || producto.proveedorVertiz || '';
    const precioFinal = obtenerPrecioFinal(producto, proveedorItem);
    const descuento = calcularDescuentoProducto(producto, item.cantidad, proveedorItem);
    
    item.precio = precioFinal.precio;
    item.descuento = descuento;
    item.importe = precioFinal.precio * item.cantidad;
    item.precioBase = precioFinal.precioBase;
    item.descuentoMonto = precioFinal.descuentoMonto;
    item.tipoCalculo = precioFinal.tipoCalculo;
    
    // ⭐ ETAPA 3: Recalcular proveedor al cambiar cantidad
    const carritoSinItem = carrito.filter(i => i.clave !== item.clave);
    const nuevoProveedor = seleccionarProveedorParaProducto(producto, carritoSinItem);
    if (nuevoProveedor) {
        item.proveedorElegido = nuevoProveedor;
    }
}

// (La sincronización de envío se hace después de renderizar, en renderizarCarrito)

function cambiarCantidad(clave, nuevaCantidad) {
    const item = carrito.find(i => i.clave === clave);
    if (!item) return;
    
    const producto = productosGlobales.find(p => p.clave === clave);
    if (!producto) return;
    
    if (nuevaCantidad <= 0) {
        eliminarDelCarrito(clave);
        return;
    }
    
    if (producto.requiereMinPiezas && producto.minPiezas > 0) {
        if (nuevaCantidad < producto.minPiezas) {
            mostrarNotificacion(`ℹ️ Este producto requiere mínimo ${producto.minPiezas} piezas para completar la compra.`);
        }
    }
    
    item.cantidad = nuevaCantidad;
    actualizarItemCarrito(item);
    renderizarCarrito();
}

function eliminarDelCarrito(clave) {
    // ⭐ ETAPA 4: Bloquear eliminación de la línea de envío
    if (clave === '__ENVIO__') {
        mostrarNotificacion('ℹ️ El envío no se puede eliminar manualmente.');
        return;
    }
    
    carrito = carrito.filter(i => i.clave !== clave && !i.esEnvio);
    
    // ⭐ ETAPA 3: Recalcular proveedores de todos los items tras eliminar
    carrito.forEach(item => {
        const producto = productosGlobales.find(p => p.clave === item.clave);
        if (!producto) return;
        const carritoSinItem = carrito.filter(i => i.clave !== item.clave);
        const nuevoProveedor = seleccionarProveedorParaProducto(producto, carritoSinItem);
        if (nuevoProveedor) {
            item.proveedorElegido = nuevoProveedor;
        }
    });
    
    // ⭐ ETAPA 4: Sincronizar envío
    carrito = sincronizarLineaEnvio(carrito);
    
    renderizarCarrito();
}

function vaciarCarrito() {
    if (carrito.filter(i => !i.esEnvio).length === 0) return;
    if (!confirm('¿Seguro que quieres vaciar el carrito?')) return;
    carrito = [];
    renderizarCarrito();
}

// ============================================
// VERIFICAR MÍNIMO DE PIEZAS
// ============================================

function verificarMinimoPiezas() {
    const productosConMinimo = carrito.filter(item => 
        item.requiereMinPiezas && item.minPiezas > 0
    );
    
    if (productosConMinimo.length === 0) {
        return { cumple: true, detalle: [] };
    }
    
    let cumple = true;
    const detalle = [];
    
    productosConMinimo.forEach(item => {
        const ok = item.cantidad >= item.minPiezas;
        if (!ok) cumple = false;
        detalle.push({
            nombre: item.nombre,
            minimo: item.minPiezas,
            actual: item.cantidad
        });
    });
    
    return { cumple, detalle };
}

// ============================================
// RENDERIZAR CARRITO
// ============================================

function renderizarCarrito() {
    const cartContent = document.getElementById('cartContent');
    const cartTotales = document.getElementById('cartTotales');
    const btnComprar = document.getElementById('btnComprar');
    
    // ⭐ ETAPA 4: Sincronizar línea de envío antes de renderizar
    carrito = sincronizarLineaEnvio(carrito);
    
    // Si el carrito solo tiene la línea de envío, tratarlo como vacío
    const itemsReales = carrito.filter(i => !i.esEnvio);
    if (itemsReales.length === 0) {
        cartContent.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-cart-plus"></i>
                <h4>Carrito vacío</h4>
                <p>Agrega productos desde la lista de resultados.</p>
            </div>
        `;
        cartTotales.style.display = 'none';
        btnComprar.disabled = false;
        btnComprar.title = '';
        btnComprar.style.opacity = '1';
        btnComprar.style.cursor = 'pointer';
        return;
    }
    
    // ⭐ ETAPA 4: Validar tonelada por proveedor (solo Estucos/Adhesivos con peso)
    const verificarPesoPorProv = verificarPesoMinimoPorProveedor(itemsReales);
    const verificarMinPiezas = verificarMinimoPiezas();
    
    let html = `
        <table class="cart-table">
            <thead>
                <tr>
                    <th>Producto</th>
                    <th>Precio</th>
                    <th>Cantidad</th>
                    <th>Descuento</th>
                    <th>Importe</th>
                    <th></th>
                </tr>
            </thead>
            <tbody>
    `;
    
    let subtotalSinDescuento = 0;
    let descuentoTotal = 0;
    let subtotal = 0;
    
    carrito.forEach(item => {
            // ⭐ PETICIÓN C: El envío NO se muestra en el carrito (se muestra en el modal de confirmación)
if (item.esEnvio) {
    // Guardar el monto del envío en una variable global para usarlo después
    window.envioCalculado = item.importe;
    // NO sumar al subtotal visible ni renderizar fila
    return;
}
        
        // ⭐ Producto normal
               // ⭐ ETAPA 9: El item ya viene con precio calculado y descuentoMonto
        const importeBase = (item.precioBase !== undefined ? item.precioBase : item.precio) * item.cantidad;
        const descuentoItem = (item.descuentoMonto !== undefined ? item.descuentoMonto : 0) * item.cantidad;
        const importeFinal = item.precio * item.cantidad;
        
        subtotalSinDescuento += importeBase;
        descuentoTotal += descuentoItem;
        subtotal += importeFinal;
        
        let pesoInfo = '';
        let pesoTotalItem = 0;
        if (item.pesoCondicion === 'SI' && item.peso > 0) {
            pesoTotalItem = item.peso * item.cantidad;
            pesoInfo = `<br><small style="color:var(--text-gray);">⚖️ ${item.peso} kg/unidad → ${pesoTotalItem.toFixed(2)} kg total</small>`;
        }
        
        let minPiezasInfo = '';
        if (item.requiereMinPiezas && item.minPiezas > 0) {
            const cumple = item.cantidad >= item.minPiezas;
            const icono = cumple ? '✅' : '⚠️';
            const color = cumple ? '#16a34a' : '#92400e';
            minPiezasInfo = `<br><small style="color:${color};font-weight:600;">${icono} Mínimo: ${item.minPiezas} piezas (${item.cantidad} actuales)</small>`;
        }
        
        let pxvInfo = '';
        if (item.pxv === 'PXV' && item.pesoCondicion === 'SI') {
            let info = '';
            if (item.cantidad >= 250 && item.descuentoVolumenQ > 0) {
                info = `✅ 5T (${item.descuentoVolumenQ}% extra)`;
            } else if (item.cantidad >= 150 && item.descuentoVolumenP > 0) {
                info = `✅ 3T (${item.descuentoVolumenP}% extra)`;
            } else {
                info = `ℹ️ ${150 - item.cantidad} und para 3T | ${250 - item.cantidad} und para 5T`;
            }
            pxvInfo = `<br><small style="color:var(--text-gray);">📦 ${info}</small>`;
        }
        
        html += `
            <tr>
                <td>
                    <strong>${escapeHtml(item.nombre)}</strong>
                    ${pesoInfo}
                    ${minPiezasInfo}
                    ${pxvInfo}
                    <br><small style="color:var(--text-gray);">${escapeHtml(item.clave)}</small>
                </td>
                <td>${formatoMexicano(item.precio)}</td>
                <td>
                    <input type="number" class="cantidad-input" 
                           value="${item.cantidad}" min="1" 
                           onchange="cambiarCantidad('${escapeHtml(item.clave)}', parseInt(this.value))">
                </td>
                              <td>${Number(item.descuento || 0).toFixed(2)}%</td>
                <td>${formatoMexicano(importeFinal)}</td>
                <td>
                    <button class="btn-eliminar" onclick="eliminarDelCarrito('${escapeHtml(item.clave)}')">
                        <i class="fas fa-trash"></i>
                    </button>
                </td>
            </tr>
        `;
    });
    
    const iva = subtotal * 0.16;
    const total = subtotal + iva;
    
    html += `
            </tbody>
        </table>
    `;
    
    if (!verificarMinPiezas.cumple) {
        html += `
            <div style="margin-top: 1.5rem; padding: 1.5rem; border-radius: 12px; background: #fef3c7; border: 2px solid #fde68a;">
                <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem;">
                    <span style="font-size: 1.5rem;">⚠️</span>
                    <span style="font-weight: 700; color: #92400e; font-size: 1.1rem;">
                        Mínimo de piezas no cumplido
                    </span>
                </div>
                <div style="background: white; padding: 0.8rem 1rem; border-radius: 8px; margin: 0.5rem 0;">
                    ${verificarMinPiezas.detalle.map(d => `
                        <div style="display: flex; justify-content: space-between; padding: 4px 0; font-size: 0.9rem; border-bottom: 1px solid #f0f0f0;">
                            <span>${d.nombre}</span>
                            <span style="color: #92400e; font-weight: 600;">${d.actual} / ${d.minimo} piezas</span>
                        </div>
                    `).join('')}
                </div>
                <div style="background: #fef3c7; padding: 0.8rem 1rem; border-radius: 8px; margin-top: 0.5rem; border: 1px solid #fde68a;">
                    <p style="margin: 0; font-weight: 600; color: #92400e;">
                        ⚠️ Debes completar el mínimo de piezas para poder realizar la compra.
                    </p>
                </div>
            </div>
        `;
    }
    
       // ⭐ ETAPA 5: Mostrar validación de tonelada SIN mencionar al proveedor
    // (el cliente no debe saber qué proveedor lo surte)
    if (verificarPesoPorProv.grupos.length > 0) {
        const totalPesoGeneral = verificarPesoPorProv.grupos.reduce((s, g) => s + g.pesoTotal, 0);
        
        html += `
            <div style="margin-top: 1.5rem; padding: 1.5rem; border-radius: 12px; background: ${verificarPesoPorProv.cumple ? '#dcfce7' : '#fef3c7'}; border: 2px solid ${verificarPesoPorProv.cumple ? '#bbf7d0' : '#fde68a'};">
                <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem;">
                    <span style="font-size: 1.5rem;">${verificarPesoPorProv.cumple ? '✅' : '⚠️'}</span>
                    <span style="font-weight: 700; color: ${verificarPesoPorProv.cumple ? '#16a34a' : '#92400e'}; font-size: 1.1rem;">
                        ${verificarPesoPorProv.cumple ? 'Tonelada combinada cumplida' : 'Tonelada combinada pendiente'}
                    </span>
                </div>
                <div style="background: white; padding: 0.8rem 1rem; border-radius: 8px; margin: 0.5rem 0;">
                    <div style="display: flex; justify-content: space-between; font-weight: 700; color: var(--primary-dark); padding: 0.3rem 0;">
                        <span>Peso total del pedido</span>
                        <span>${totalPesoGeneral.toFixed(2)} kg</span>
                    </div>
                </div>
                ${!verificarPesoPorProv.cumple ? `
                    <div style="background: #fef3c7; padding: 0.8rem 1rem; border-radius: 8px; margin-top: 0.5rem; border: 1px solid #fde68a;">
                        <p style="margin: 0; font-weight: 600; color: #92400e;">
                            ${verificarPesoPorProv.mensaje}
                        </p>
                        ${verificarPesoPorProv.recomendaciones.length > 0 ? `
                            <div style="margin-top:0.5rem; font-size:0.85rem; color:#92400e;">
                                <strong>Sugerencias para completar la tonelada:</strong>
                                <ul style="margin:0.3rem 0 0 1.2rem; padding:0;">
                                    ${verificarPesoPorProv.recomendaciones[0].productosSugeridos.map(n => `<li>${escapeHtml(n)}</li>`).join('')}
                                </ul>
                            </div>
                        ` : ''}
                    </div>
                ` : `
                    <div style="background: #dcfce7; padding: 0.8rem 1rem; border-radius: 8px; margin-top: 0.5rem; border: 1px solid #bbf7d0;">
                        <p style="margin: 0; font-weight: 600; color: #16a34a;">
                            ✅ ¡Ya puedes realizar tu compra!
                        </p>
                    </div>
                `}
            </div>
        `;
    }
    
    cartContent.innerHTML = html;
    cartTotales.style.display = 'block';
    
    document.getElementById('subtotalSinDescuento').textContent = formatoMexicano(subtotalSinDescuento);
    document.getElementById('descuentoTotal').textContent = '-' + formatoMexicano(descuentoTotal);
    document.getElementById('subtotal').textContent = formatoMexicano(subtotal);
    document.getElementById('iva').textContent = formatoMexicano(iva);
    document.getElementById('total').textContent = formatoMexicano(total);
    
    let puedeComprar = true;
    let motivoBloqueo = '';
    
    // ⭐ ETAPA 4: Validar tonelada por proveedor
    if (verificarPesoPorProv.grupos.length > 0 && !verificarPesoPorProv.cumple) {
        puedeComprar = false;
        motivoBloqueo = verificarPesoPorProv.mensaje || '⚠️ Debes completar la tonelada combinada con un solo proveedor.';
    }
    
    if (!verificarMinPiezas.cumple) {
        puedeComprar = false;
        motivoBloqueo = '⚠️ Debes completar el mínimo de piezas requerido para todos los productos.';
    }
    
       if (puedeComprar) {
        btnComprar.disabled = false;
        btnComprar.title = '';
        btnComprar.style.opacity = '1';
        btnComprar.style.cursor = 'pointer';
    } else {
        btnComprar.disabled = true;
        btnComprar.title = motivoBloqueo;
        btnComprar.style.opacity = '0.5';
        btnComprar.style.cursor = 'not-allowed';
    }
    
    // ⭐ ETAPA 6 (fix): Refrescar la lista de productos para reflejar cambios
    // de compatibilidad (los incompatibles desaparecen, los compatibles aparecen)
    if (document.getElementById('resultsSection') && 
        document.getElementById('resultsSection').style.display !== 'none' &&
        document.getElementById('searchInput')) {
        buscarProductos();
    }
}
// ============================================
// VERIFICACIÓN DE PESO MÍNIMO
// ============================================

function verificarPesoMinimo() {
    console.log('🔍 Verificando peso mínimo...');
    
    const productosConPeso = carrito.filter(item => {
        const producto = productosGlobales.find(p => p.clave === item.clave);
        return producto && producto.pesoCondicion === 'SI' && producto.peso > 0;
    });
    
    console.log(`📊 Productos con peso en carrito: ${productosConPeso.length}`);
    
    if (productosConPeso.length === 0) {
        return { 
            cumple: true, 
            pesoTotal: 0, 
            productosConPeso: 0,
            mensaje: '',
            productosAfectados: []
        };
    }
    
    let pesoTotal = 0;
    const productosAfectados = [];
    
    productosConPeso.forEach(item => {
        const producto = productosGlobales.find(p => p.clave === item.clave);
        if (producto) {
            const pesoItem = producto.peso * item.cantidad;
            pesoTotal += pesoItem;
            productosAfectados.push({
                nombre: item.nombre,
                cantidad: item.cantidad,
                pesoUnitario: producto.peso,
                pesoTotal: pesoItem
            });
        }
    });
    
    console.log(`⚖️ PESO TOTAL: ${pesoTotal.toFixed(2)} kg`);
    
    if (pesoTotal >= PESO_MINIMO_TONELADA) {
        return { 
            cumple: true, 
            pesoTotal: pesoTotal, 
            productosConPeso: productosConPeso.length,
            productosAfectados: productosAfectados,
            mensaje: `✅ ¡Cumpliste con el peso mínimo! Total: ${pesoTotal.toFixed(2)} kg (1 tonelada)` 
        };
    } else {
        return { 
            cumple: false, 
            pesoTotal: pesoTotal, 
            productosConPeso: productosConPeso.length,
            productosAfectados: productosAfectados,
            mensaje: `⚠️ Peso total: ${pesoTotal.toFixed(2)} kg. Se requiere mínimo ${PESO_MINIMO_TONELADA} kg (1 tonelada). Faltan ${(PESO_MINIMO_TONELADA - pesoTotal).toFixed(2)} kg.` 
        };
    }
}

// ============================================
// MODAL DE DIRECCIÓN DE ENVÍO
// ============================================

function abrirModalDireccion() {
    if (carrito.length === 0) {
        mostrarNotificacion('⚠️ El carrito está vacío');
        return;
    }
    
    // Modo "pago"
    window._modoModalDireccion = 'pago';
    
    // ⭐ ETAPA 9 (Opción B, capa frontend): Validar elegibilidad por localidad
    // antes de abrir el modal de pago.
    // Si algún producto del carrito no es elegible en la localidad actual,
    // NO se permite continuar. Esto evita que el cliente transfiera dinero
    // y el backend rechace después.
    const itemsReales = carrito.filter(i => !i.esEnvio);
    const productosNoElegibles = [];
    
    for (const item of itemsReales) {
        const producto = productosGlobales.find(p => p.clave === item.clave);
        if (!producto) {
            // El producto ya no existe (fue eliminado del Sheet).
            productosNoElegibles.push({ nombre: item.nombre, motivo: 'ya no disponible' });
            continue;
        }
        
        if (!productoTieneProveedorElegible(producto)) {
            productosNoElegibles.push({ nombre: producto.nombre, motivo: 'sin cobertura en tu localidad' });
        }
    }
    
    if (productosNoElegibles.length > 0) {
        const nombres = productosNoElegibles.map(p => `"${p.nombre}"`).join(', ');
        mostrarNotificacion(`⚠️ No puedes continuar: ${nombres} no tiene(n) cobertura en tu localidad. Elimínalo(s) del carrito o cambia de dirección.`);
        return;
    }
    
    // Validaciones de peso y piezas
    const verificarPeso = verificarPesoMinimo();
    if (verificarPeso.productosConPeso > 0 && !verificarPeso.cumple) {
        mostrarNotificacion('⚠️ ' + verificarPeso.mensaje);
        return;
    }
    
    const verificarMinPiezas = verificarMinimoPiezas();
    if (!verificarMinPiezas.cumple) {
        mostrarNotificacion('⚠️ Debes completar el mínimo de piezas requerido para todos los productos.');
        return;
    }
    
    // Configurar modal para modo pago
    document.getElementById('modalDireccionTitulo').textContent = '📦 Confirmar dirección de entrega';
    document.getElementById('modalDireccionSubtitulo').textContent = 'Esta es la dirección que seleccionaste al inicio';
    document.getElementById('modalDireccionModoPago').style.display = 'block';
    document.getElementById('modalDireccionModoInicial').style.display = 'none';
    
    // Renderizar resumen de la dirección inicial
    const dir = window.direccionInicialSeleccionada;
    const resumenContenido = document.getElementById('dirResumenContenido');
    const avisoSinSeleccion = document.getElementById('dirSinSeleccion');
    const btnConfirmar = document.getElementById('btnConfirmarDireccionPago');
    
    if (!dir || !dir.nombre) {
        resumenContenido.innerHTML = '';
        avisoSinSeleccion.style.display = 'block';
        btnConfirmar.disabled = true;
        btnConfirmar.style.opacity = '0.5';
        btnConfirmar.style.cursor = 'not-allowed';
    } else {
        resumenContenido.innerHTML = `
            <p style="margin:0 0 0.5rem 0; font-weight:700; color:var(--primary-dark); font-size:1.05rem;">
                <i class="fas fa-map-marker-alt" style="color:var(--accent-orange);"></i>
                ${escapeHtml(dir.nombre)}
            </p>
            <p style="margin:0.2rem 0; font-size:0.9rem; color:var(--text-gray);">
                <strong>Calle:</strong> ${escapeHtml(dir.calle || '---')}
            </p>
            <p style="margin:0.2rem 0; font-size:0.9rem; color:var(--text-gray);">
                <strong>Colonia:</strong> ${escapeHtml(dir.colonia || '---')}
            </p>
            <p style="margin:0.2rem 0; font-size:0.9rem; color:var(--text-gray);">
                <strong>Alcaldía:</strong> ${escapeHtml(dir.alcaldia || '---')}
            </p>
            <p style="margin:0.2rem 0; font-size:0.9rem; color:var(--text-gray);">
                <strong>Estado:</strong> ${escapeHtml(dir.estado || '---')}
            </p>
            <p style="margin:0.2rem 0; font-size:0.9rem; color:var(--text-gray);">
                <strong>C.P.:</strong> ${escapeHtml(dir.cp || '---')}
            </p>
            <p style="margin:0.2rem 0; font-size:0.9rem; color:var(--text-gray);">
                <strong>Teléfono:</strong> ${escapeHtml(dir.telefono || '---')}
            </p>
            <p style="margin:0.2rem 0; font-size:0.9rem; color:var(--text-gray);">
                <strong>Recibe:</strong> ${escapeHtml(dir.nombreRecibe || '---')}
            </p>
        `;
        avisoSinSeleccion.style.display = 'none';
        btnConfirmar.disabled = false;
        btnConfirmar.style.opacity = '1';
        btnConfirmar.style.cursor = 'pointer';
    }
    
    document.getElementById('modalDireccionMensaje').innerHTML = '';
    document.getElementById('modalDireccionMensaje').style.display = 'none';
    
    document.getElementById('modalDireccion').classList.add('active');
}

// ⭐ NUEVA: confirma la dirección de pago (solo lectura) y abre fecha de entrega
function confirmarDireccionParaPago() {
    const dir = window.direccionInicialSeleccionada;
    
    if (!dir || !dir.nombre) {
        mostrarMensajeModalDireccion('error', '⚠️ Debes seleccionar una dirección al inicio antes de continuar.');
        return;
    }
    
    if (!dir.mapsUrl) {
        mostrarMensajeModalDireccion('error', '⚠️ Esta dirección no tiene URL de Google Maps. Edítala en "Mis Direcciones" o elige otra.');
        return;
    }
    
    // Poblar window.datosEnvio con la dirección inicial
    window.datosEnvio = {
        calle: dir.calle || '',
        colonia: dir.colonia || '',
        alcaldia: dir.alcaldia || '',
        estado: dir.estado || '',
        cp: dir.cp || '',
        mapsUrl: dir.mapsUrl || '',
        telefono: dir.telefono || '',
        nombreRecibe: dir.nombreRecibe || '',
        nombreDireccion: dir.nombre || 'Sin nombre'
    };
    
    cerrarModalDireccion();
    abrirModalFechaEntrega();
}

function cargarDireccionSeleccionada() {
    const select = document.getElementById('direccionSelector');
    const index = parseInt(select.value);
    
    if (isNaN(index) || index < 0 || index >= direccionesCliente.length) {
        // No hay dirección seleccionada: limpiar campos y variable
        direccionSeleccionadaNombre = null;
        document.getElementById('dirCalle').value = '';
        document.getElementById('dirColonia').value = '';
        document.getElementById('dirAlcaldia').value = '';
        document.getElementById('dirEstado').value = '';
        document.getElementById('dirCP').value = '';
        document.getElementById('dirMaps').value = '';
        document.getElementById('dirTelefono').value = '';
        document.getElementById('dirNombreRecibe').value = '';
        document.getElementById('dirGuardarNombre').value = '';
        document.getElementById('dirGuardarCheck').checked = false;
        document.getElementById('dirGuardarCampos').style.display = 'none';
        return;
    }
    
    const dir = direccionesCliente[index];
    
    // ⭐ Guardar el nombre de la dirección seleccionada
    direccionSeleccionadaNombre = dir.nombre || 'Sin nombre';
    
    document.getElementById('dirCalle').value = dir.calle || '';
    document.getElementById('dirColonia').value = dir.colonia || '';
    document.getElementById('dirAlcaldia').value = dir.alcaldia || '';
    document.getElementById('dirEstado').value = dir.estado || '';
    document.getElementById('dirCP').value = dir.cp || '';
    document.getElementById('dirMaps').value = dir.mapsUrl || '';
    document.getElementById('dirTelefono').value = dir.telefono || '';
    document.getElementById('dirNombreRecibe').value = dir.nombreRecibe || '';
    
    document.getElementById('dirGuardarCheck').checked = false;
    document.getElementById('dirGuardarCampos').style.display = 'none';
}

function cerrarModalDireccion() {
    document.getElementById('modalDireccion').classList.remove('active');
}

async function continuarConPago() {
    const calle = document.getElementById('dirCalle').value.trim();
    const colonia = document.getElementById('dirColonia').value.trim();
    const alcaldia = document.getElementById('dirAlcaldia').value.trim();
    const estado = document.getElementById('dirEstado').value.trim();
    const cp = document.getElementById('dirCP').value.trim();
    const telefono = document.getElementById('dirTelefono').value.trim();
    const nombreRecibe = document.getElementById('dirNombreRecibe').value.trim();
    const mapsUrl = document.getElementById('dirMaps').value.trim();
    const nombreDireccion = document.getElementById('dirGuardarNombre').value.trim();
    
    if (!mapsUrl) {
        mostrarMensajeModalDireccion('error', '⚠️ La URL de Google Maps es obligatoria. Por favor, proporciona la ubicación exacta.');
        return;
    }
    
    if (!calle || !colonia || !alcaldia || !estado || !cp || !telefono || !nombreRecibe) {
        mostrarMensajeModalDireccion('error', '⚠️ Por favor, completa todos los campos obligatorios de dirección.');
        return;
    }
    
    if (!nombreDireccion) {
        mostrarMensajeModalDireccion('error', '⚠️ Por favor, asigna un nombre a la dirección para guardarla.');
        return;
    }
    
    // Guardar la nueva dirección
    const guardado = await guardarNuevaDireccion({
        nombre: nombreDireccion,
        calle: calle,
        colonia: colonia,
        alcaldia: alcaldia,
        estado: estado,
        cp: cp,
        mapsUrl: mapsUrl,
        telefono: telefono,
        nombreRecibe: nombreRecibe
    });
    
    if (!guardado) {
        mostrarMensajeModalDireccion('error', '❌ Error al guardar la dirección. Intenta de nuevo.');
        return;
    }
    
    // ============================================
    // Modo inicial: refrescar el selector del Paso 1
    // ============================================
    if (window._modoModalDireccion === 'inicial') {
        cerrarModalDireccion();
        
        // Recargar direcciones desde el backend para incluir la nueva
        await cargarDireccionesCliente();
        
        // Refrescar el selector del Paso 1
        inicializarPasoDireccion();
        
        // Auto-seleccionar la dirección recién guardada (la última de la lista)
        const select = document.getElementById('selectDireccionInicial');
        if (select && direccionesCliente.length > 0) {
            select.value = direccionesCliente.length - 1;
            habilitarContinuarDireccion();
        }
        
        mostrarNotificacion('✅ Dirección registrada. Ahora presiona "Continuar".');
        window._modoModalDireccion = null;
        return;
    }
    
    // Este bloque nunca debería ejecutarse en modo pago (el pago usa confirmarDireccionParaPago)
    cerrarModalDireccion();
    abrirModalFechaEntrega();
}

function mostrarMensajeModalDireccion(tipo, mensaje) {
    const div = document.getElementById('modalDireccionMensaje');
    div.className = tipo === 'exito' ? 'mensaje-exito' : 'mensaje-error';
    div.innerHTML = mensaje;
    div.style.display = 'block';
}

// ============================================
// MODAL DE FECHA DE ENTREGA
// ============================================

function abrirModalFechaEntrega() {
    fechaEntregaSeleccionada = null;
    document.getElementById('fechaSeleccionadaInfo').style.display = 'none';
    document.getElementById('btnContinuarAlPago').disabled = true;
    document.getElementById('modalFechaEntregaMensaje').style.display = 'none';
    generarCalendario();
    document.getElementById('modalFechaEntrega').classList.add('active');
}

function cerrarModalFechaEntrega() {
    document.getElementById('modalFechaEntrega').classList.remove('active');
    fechaEntregaSeleccionada = null;
}

// ============================================
// ⭐ ETAPA 5: Calendario dinámico por días de entrega del proveedor
// ============================================

// Devuelve el máximo de diasEntrega entre los proveedores involucrados en el carrito.
// Si no hay items o no hay condiciones, devuelve 1 (default).
function calcularDiasEntregaMaximo() {
    const itemsReales = carrito.filter(i => !i.esEnvio);
    if (itemsReales.length === 0) return 1;
    
    const proveedoresInvolucrados = new Set();
    itemsReales.forEach(item => {
        if (item.proveedorElegido) {
            proveedoresInvolucrados.add(item.proveedorElegido);
        }
    });
    
    if (proveedoresInvolucrados.size === 0) return 1;
    if (!Array.isArray(condicionesProveedorGlobales)) return 1;
    
    let maxDias = 1;
    proveedoresInvolucrados.forEach(prov => {
        const cond = condicionesProveedorGlobales.find(c => c.proveedor === prov);
        if (cond && cond.diasEntrega > maxDias) {
            maxDias = cond.diasEntrega;
        }
    });
    
    return maxDias;
}

// Devuelve la lista de proveedores involucrados (para logs)
function listarProveedoresCarrito() {
    const itemsReales = carrito.filter(i => !i.esEnvio);
    const set = new Set();
    itemsReales.forEach(item => {
        if (item.proveedorElegido) set.add(item.proveedorElegido);
    });
    return Array.from(set);
}

function generarCalendario() {
    const ahora = new Date();
    const horaActual = ahora.getHours();
    const minutosActuales = ahora.getMinutes();
    const diaSemanaHoy = ahora.getDay();
    
    const esDespuesDe540 = (horaActual > 17) || (horaActual === 17 && minutosActuales >= 40);
    const esViernesDespuesDe540 = (diaSemanaHoy === 5 && esDespuesDe540);
    const esSabado = (diaSemanaHoy === 6);
    const esDomingo = (diaSemanaHoy === 0);
    const normalizaAlLunes = esViernesDespuesDe540 || esSabado || esDomingo;
    
    // ============================================
    // ⭐ ETAPA 5: Días de entrega del proveedor (máximo entre los involucrados)
    // ============================================
        const diasEntregaMaximo = calcularDiasEntregaMaximo();
    
    console.log('📅 Días de entrega máximos:', diasEntregaMaximo);
    
    // ============================================
    // ⭐ "Hoy normalizado": base desde donde se cuenta diasEntrega
    // - Viernes >17:40, sábado, domingo → lunes siguiente (00:00)
    // - Día hábil >17:40 → siguiente día hábil (00:00)
    // - Día hábil antes de 17:40 → hoy (00:00)
    // ============================================
    const base = new Date(ahora);
    base.setHours(0, 0, 0, 0);
    
    if (normalizaAlLunes) {
        // Avanzar al siguiente lunes
        while (base.getDay() !== 1) {
            base.setDate(base.getDate() + 1);
        }
    } else if (esDespuesDe540) {
        // Día hábil >17:40 → siguiente día hábil
        base.setDate(base.getDate() + 1);
        while (base.getDay() === 0 || base.getDay() === 6) {
            base.setDate(base.getDate() + 1);
        }
    }
    // Si no, base = hoy a medianoche
    
    console.log('📅 Día base (desde donde se cuenta diasEntrega):', base.toLocaleDateString('es-MX', {weekday:'long', day:'numeric', month:'long', year:'numeric'}));
    
    // ============================================
    // ⭐ Sumar diasEntregaMaximo días calendario desde base
    // Luego avanzar hasta el primer día hábil (saltar sáb/dom)
    // ============================================
    const fechaMinima = new Date(base);
    fechaMinima.setHours(0, 0, 0, 0);
    fechaMinima.setDate(fechaMinima.getDate() + diasEntregaMaximo);
    
    let guard = 0;
    while (guard < 30) {
        const dia = fechaMinima.getDay();
        if (dia !== 0 && dia !== 6) break; // día hábil → salir
        fechaMinima.setDate(fechaMinima.getDate() + 1);
        guard++;
    }
    
    console.log('📅 Primer día hábil seleccionable:', fechaMinima.toLocaleDateString('es-MX', {weekday:'long', day:'numeric', month:'long', year:'numeric'}));
    
    // ============================================
    // ⭐ Renderizar calendario
    // ============================================
    const diasAMostrar = 30;
    const container = document.getElementById('calendarioContainer');
    
    let html = `
        <div style="display:grid; grid-template-columns: repeat(7, 1fr); gap:0.5rem; text-align:center; font-size:0.85rem; font-weight:600; color:var(--text-gray); margin-bottom:0.5rem;">
            <div>Dom</div><div>Lun</div><div>Mar</div><div>Mié</div><div>Jue</div><div>Vie</div><div>Sáb</div>
        </div>
        <div style="display:grid; grid-template-columns: repeat(7, 1fr); gap:0.5rem;">
    `;
    
    const diaSemana = ahora.getDay();
    for (let i = 0; i < diaSemana; i++) html += `<div></div>`;
    
    for (let i = 0; i < diasAMostrar; i++) {
        const fecha = new Date(ahora);
        fecha.setDate(fecha.getDate() + i);
        fecha.setHours(0, 0, 0, 0);
        
        const diaSemanaFecha = fecha.getDay();
        const esFinDeSemana = (diaSemanaFecha === 0 || diaSemanaFecha === 6);
        const esAntesDeFechaMinima = fecha < fechaMinima;
        const esHoy = (i === 0);
        
         const fechaStr = fecha.getFullYear() + '-' + String(fecha.getMonth() + 1).padStart(2, '0') + '-' + String(fecha.getDate()).padStart(2, '0');
        const diaNumero = fecha.getDate();
        const mesNombre = fecha.toLocaleDateString('es-MX', { month: 'short' });
        
        // ⭐ ETAPA 5: Solo se bloquea por hoy, fin de semana y fecha < fechaMinima
        // (R5 ya está aplicado en el cálculo de fechaMinima)
        let deshabilitado = false;
        if (esHoy) deshabilitado = true;
        else if (esFinDeSemana) deshabilitado = true;
        else if (esAntesDeFechaMinima) deshabilitado = true;
        
        const estilo = deshabilitado 
            ? 'background:#f3f4f6; color:#9ca3af; cursor:not-allowed; padding:0.8rem 0.3rem; border-radius:8px; font-size:0.85rem;'
            : 'background:white; color:var(--primary-dark); cursor:pointer; padding:0.8rem 0.3rem; border-radius:8px; border:2px solid #e2e8f0; font-size:0.85rem; transition:all 0.2s;';
        
        const onclick = deshabilitado ? '' : `onclick="seleccionarFechaEntrega('${fechaStr}', '${fecha.toLocaleDateString('es-MX', {weekday:'long', day:'numeric', month:'long', year:'numeric'})}')"`;
        
        html += `
            <div class="${deshabilitado ? 'dia-deshabilitado' : 'dia-disponible'}" style="${estilo}" ${onclick}>
                <div style="font-weight:700; font-size:1rem;">${diaNumero}</div>
                <div style="font-size:0.7rem;">${mesNombre}</div>
            </div>
        `;
    }
    
    html += `</div>`;
        html += `
        <div style="margin-top:1rem; font-size:0.8rem; color:var(--text-gray); text-align:center;">
            ${esDespuesDe540 
                ? '⏰ Son más de las 5:40 pm, por lo que tu pedido se procesa al siguiente día hábil.' 
                : '⏰ Pedidos antes de las 5:40 pm se procesan el mismo día.'}
            <br>Sábados y domingos no hay entregas.
            <br>Los días de entrega dependen del proveedor asignado.
        </div>
    `;
    
    container.innerHTML = html;
}

function seleccionarFechaEntrega(fechaISO, fechaTexto) {
    fechaEntregaSeleccionada = { iso: fechaISO, texto: fechaTexto };
    document.getElementById('fechaSeleccionadaTexto').textContent = fechaTexto;
    document.getElementById('fechaSeleccionadaInfo').style.display = 'block';
    document.getElementById('btnContinuarAlPago').disabled = false;
    
    document.querySelectorAll('#calendarioContainer .dia-disponible').forEach(el => {
        el.style.background = 'white';
        el.style.borderColor = '#e2e8f0';
        el.style.color = 'var(--primary-dark)';
    });
    
    const fechaObj = new Date(fechaISO + 'T00:00:00');
    const diaNumero = fechaObj.getDate();
    const mesObjetivo = fechaObj.toLocaleDateString('es-MX', { month: 'short' });
    document.querySelectorAll('#calendarioContainer .dia-disponible').forEach(el => {
        const diaEl = el.querySelector('div:first-child');
        const mesEl = el.querySelector('div:last-child');
        if (diaEl && mesEl && diaEl.textContent === String(diaNumero) && mesEl.textContent === mesObjetivo) {
            el.style.background = '#fef3c7';
            el.style.borderColor = 'var(--accent-orange)';
            el.style.color = 'var(--primary-dark)';
        }
    });
}

function confirmarFechaEntrega() {
    if (!fechaEntregaSeleccionada) return;
    window.fechaEntregaSeleccionada = fechaEntregaSeleccionada;
    cerrarModalFechaEntrega();
    abrirModalFacturacion();
}
// ============================================
// MODAL DE FACTURACIÓN (Bloque 2)
// ============================================
let facturaSeleccionModal = null;

function abrirModalFacturacion() {
    facturaSeleccionModal = null;
    requiereFactura = false;
    datosFacturaSeleccionados = null;
    
    const btnSi = document.getElementById('btnFacturaSi');
    const btnNo = document.getElementById('btnFacturaNo');
    if (btnSi) btnSi.style.borderColor = '#e2e8f0';
    if (btnNo) btnNo.style.borderColor = '#e2e8f0';
    
    const container = document.getElementById('facturaRazonSocialContainerModal');
    if (container) container.style.display = 'none';
    
    const preview = document.getElementById('facturaDatosPreviewModal');
    if (preview) preview.style.display = 'none';
    
    const btnContinuar = document.getElementById('btnContinuarFacturacion');
    if (btnContinuar) btnContinuar.disabled = true;
    
    const mensaje = document.getElementById('modalFacturacionMensaje');
    if (mensaje) mensaje.style.display = 'none';
    
    const select = document.getElementById('facturaRazonSocialSelectModal');
    if (select) {
        select.innerHTML = '<option value="">-- Selecciona una razón social --</option>';
        facturacionCliente.forEach((fact, index) => {
            const option = document.createElement('option');
            option.value = index;
            option.textContent = fact.razonSocial || fact.nombre || `Facturación ${index + 1}`;
            select.appendChild(option);
        });
        select.value = '';
    }
    
    document.getElementById('modalFacturacion').classList.add('active');
}

function cerrarModalFacturacion() {
    document.getElementById('modalFacturacion').classList.remove('active');
    facturaSeleccionModal = null;
}

function seleccionarFacturaModal(opcion) {
    facturaSeleccionModal = opcion;
    
    const btnSi = document.getElementById('btnFacturaSi');
    const btnNo = document.getElementById('btnFacturaNo');
    const container = document.getElementById('facturaRazonSocialContainerModal');
    const btnContinuar = document.getElementById('btnContinuarFacturacion');
    
    if (opcion === 'si') {
        if (btnSi) btnSi.style.borderColor = 'var(--accent-orange)';
        if (btnNo) btnNo.style.borderColor = '#e2e8f0';
        if (container) container.style.display = 'block';
        if (btnContinuar) btnContinuar.disabled = true;
    } else {
        if (btnNo) btnNo.style.borderColor = 'var(--accent-orange)';
        if (btnSi) btnSi.style.borderColor = '#e2e8f0';
        if (container) container.style.display = 'none';
        if (btnContinuar) btnContinuar.disabled = false;
        requiereFactura = false;
        datosFacturaSeleccionados = null;
    }
}

function cargarDatosFacturaSeleccionadosModal() {
    const select = document.getElementById('facturaRazonSocialSelectModal');
    const index = parseInt(select.value);
    const btnContinuar = document.getElementById('btnContinuarFacturacion');
    
    if (isNaN(index) || index < 0 || index >= facturacionCliente.length) {
        const preview = document.getElementById('facturaDatosPreviewModal');
        if (preview) preview.style.display = 'none';
        datosFacturaSeleccionados = null;
        if (btnContinuar) btnContinuar.disabled = true;
        return;
    }
    
    const fact = facturacionCliente[index];
    datosFacturaSeleccionados = fact;
    
    document.getElementById('facturaPreviewRFCModal').textContent = fact.rfc || '---';
    document.getElementById('facturaPreviewUsoModal').textContent = fact.usoCFDI || '---';
    document.getElementById('facturaPreviewCPModal').textContent = fact.cp || '---';
    document.getElementById('facturaPreviewRegimenModal').textContent = fact.regimen || '---';
    document.getElementById('facturaPreviewCorreoModal').textContent = fact.correo || '---';
    
    document.getElementById('facturaDatosPreviewModal').style.display = 'block';
    
    if (btnContinuar) btnContinuar.disabled = false;
}

function confirmarFacturacion() {
    if (facturaSeleccionModal === 'si') {
        if (!datosFacturaSeleccionados) {
            const mensaje = document.getElementById('modalFacturacionMensaje');
            if (mensaje) {
                mensaje.className = 'mensaje-error';
                mensaje.innerHTML = '⚠️ Por favor, selecciona una razón social para facturar.';
                mensaje.style.display = 'block';
            }
            return;
        }
        requiereFactura = true;
    } else {
        requiereFactura = false;
        datosFacturaSeleccionados = null;
    }
    
    cerrarModalFacturacion();
    abrirModalPago();
}
// ============================================
// FUNCIONES DE PAGO
// ============================================

function abrirModalPago() {
    const modal = document.getElementById('modalPago');
    modal.classList.add('active');
    
    document.getElementById('modalMensaje').innerHTML = '';
    document.getElementById('modalMensaje').style.display = 'none';
    document.getElementById('formTransferencia').style.display = 'none';
    document.getElementById('formCredito').style.display = 'none';
    
    let total = calcularTotal();
    let montoPago = total;
    let montoCredito = 0;
    let esCreditoParcial = false;
    let infoCredito = null;
    let puedeUsarCredito = false;
    let montoExcedente = 0;
    
    if (clienteCreditoHabilitado) {
        infoCredito = verificarCreditoDisponible();
        infoCreditoCalculado = infoCredito;
        puedeUsarCredito = infoCredito.puedeUsarCredito || false;
        esCreditoParcial = infoCredito.tipo === 'credito_parcial' && infoCredito.excedeLimite;
        montoExcedente = infoCredito.montoExcedente || 0;
        
        if (esCreditoParcial) {
            montoPago = infoCredito.montoExcedente || infoCredito.montoPago;
            montoCredito = infoCredito.montoCredito;
        } else if (infoCredito.tipo === 'credito_total') {
            montoPago = 0;
            montoCredito = total;
            puedeUsarCredito = true;
        } else if (infoCredito.tipo === 'no_habilitado') {
            puedeUsarCredito = false;
            montoPago = total;
            montoCredito = 0;
        }
    }
    
    window._infoCredito = infoCredito;
    window._esCreditoParcial = esCreditoParcial;
    window._montoPago = montoPago;
    window._montoCredito = montoCredito;
    window._puedeUsarCredito = puedeUsarCredito;
    window._montoExcedente = montoExcedente;
    
    document.getElementById('montoTransferencia').textContent = formatoMexicano(total);
    document.getElementById('totalCredito').textContent = formatoMexicano(total);
    
    const btnCredito = document.getElementById('btnCredito');
    if (btnCredito) {
        if (clienteCreditoHabilitado && puedeUsarCredito) {
            btnCredito.style.display = 'block';
            btnCredito.disabled = false;
            btnCredito.title = '';
            btnCredito.style.opacity = '1';
            btnCredito.style.cursor = 'pointer';
        } else {
            btnCredito.style.display = 'block';
            btnCredito.disabled = true;
            if (!clienteCreditoHabilitado) {
                btnCredito.title = 'El crédito no está habilitado para este cliente';
            } else if (!puedeUsarCredito) {
                btnCredito.title = 'No puedes usar crédito. El pago de contado es obligatorio.';
            }
            btnCredito.style.opacity = '0.5';
            btnCredito.style.cursor = 'not-allowed';
        }
    }
    
        // Bloque 2: la factura ya se eligió en el modal anterior.
    // No se resetea aquí para no perder la selección del cliente.
    
    pagoSeleccionado = null;
    document.querySelectorAll('.opciones-pago button').forEach(b => b.classList.remove('selected'));
    
    if (!clienteCreditoHabilitado || !puedeUsarCredito) {
        seleccionarPago('transferencia');
    }
}

function cerrarModalPago() {
    document.getElementById('modalPago').classList.remove('active');
    document.getElementById('modalMensaje').innerHTML = '';
    document.getElementById('modalMensaje').style.display = 'none';
    document.getElementById('formTransferencia').style.display = 'none';
    document.getElementById('formCredito').style.display = 'none';
    comprobanteBase64 = null;
    comprobanteNombre = null;
    comprobanteTipo = null;
    document.getElementById('fileName').textContent = 'Ningún archivo seleccionado';
    infoCreditoCalculado = null;
    
    window._infoCredito = null;
    window._esCreditoParcial = false;
    window._montoPago = 0;
    window._montoCredito = 0;
    window._puedeUsarCredito = false;
    window._montoExcedente = 0;
}

function seleccionarPago(tipo) {
    pagoSeleccionado = tipo;
    document.querySelectorAll('.opciones-pago button').forEach(b => b.classList.remove('selected'));
    
    document.getElementById('modalMensaje').innerHTML = '';
    document.getElementById('modalMensaje').style.display = 'none';
    
    const formTransferencia = document.getElementById('formTransferencia');
    const formCredito = document.getElementById('formCredito');
    const btnConfirmarCredito = document.getElementById('btnConfirmarCredito');
    const btnConfirmarTransferencia = document.getElementById('btnConfirmarTransferencia');
    
    if (tipo === 'transferencia') {
        document.getElementById('btnTransferencia').classList.add('selected');
        if (formTransferencia) formTransferencia.style.display = 'block';
        if (formCredito) formCredito.style.display = 'none';
        
        const total = calcularTotal();
        document.getElementById('montoTransferencia').textContent = formatoMexicano(total);
        
        if (btnConfirmarCredito) btnConfirmarCredito.style.display = 'none';
        if (btnConfirmarTransferencia) {
            btnConfirmarTransferencia.style.display = 'block';
            btnConfirmarTransferencia.innerHTML = '<i class="fas fa-paper-plane"></i> Confirmar Compra';
        }
        
        validarCamposTransferencia();
        
    } else if (tipo === 'credito') {
        document.getElementById('btnCredito').classList.add('selected');
        if (formCredito) formCredito.style.display = 'block';
        if (formTransferencia) formTransferencia.style.display = 'none';
        
        // ⭐ RECALCULAR CRÉDITO EN EL MOMENTO
        const infoCreditoActual = verificarCreditoDisponible();
        infoCreditoCalculado = infoCreditoActual;
        
        const esCreditoParcialActual = infoCreditoActual.tipo === 'credito_parcial' && infoCreditoActual.excedeLimite;
        const montoExcedenteActual = infoCreditoActual.montoExcedente || 0;
        const montoCreditoActual = infoCreditoActual.montoCredito || 0;
        
        // Actualizar variables globales
        window._infoCredito = infoCreditoActual;
        window._esCreditoParcial = esCreditoParcialActual;
        window._montoExcedente = montoExcedenteActual;
        window._montoPago = infoCreditoActual.montoPago || 0;
        window._montoCredito = montoCreditoActual;
        
        if (esCreditoParcialActual && infoCreditoActual.excedeLimite) {
            const mensajeHTML = `
                <div style="background: #fef3c7; padding: 1rem; border-radius: 12px; margin-bottom: 1rem; border: 1px solid #fde68a;">
                    <p style="margin: 0; font-weight: 600; color: #92400e;">
                        ⚠️ Excedes el límite de crédito
                    </p>
                    <p style="margin: 0.5rem 0 0 0; font-size: 0.9rem; color: #92400e;">
                        <strong>Monto a pagar (excedente):</strong> ${formatoMexicano(montoExcedenteActual)}
                        <br>
                        <strong>Monto a crédito:</strong> ${formatoMexicano(montoCreditoActual)}
                    </p>
                    <p style="margin: 0.5rem 0 0 0; font-size: 0.85rem; color: #92400e;">
                        Para usar crédito, deberás pagar el excedente de contado.
                        <br>
                        <strong>Completa los datos de transferencia para pagar el excedente y finalizar la compra.</strong>
                    </p>
                </div>
            `;
            document.getElementById('modalMensaje').innerHTML = mensajeHTML;
            document.getElementById('modalMensaje').style.display = 'block';
            
            if (formTransferencia) {
                formTransferencia.style.display = 'block';
                document.getElementById('montoTransferencia').textContent = formatoMexicano(montoExcedenteActual);
            }
            
            if (btnConfirmarTransferencia) btnConfirmarTransferencia.style.display = 'none';
            if (btnConfirmarCredito) {
                btnConfirmarCredito.style.display = 'block';
                btnConfirmarCredito.innerHTML = '<i class="fas fa-university"></i> Pagar Excedente y Finalizar';
                btnConfirmarCredito.disabled = true;
                btnConfirmarCredito.title = 'Completa el número de referencia y sube el comprobante';
                btnConfirmarCredito.style.opacity = '0.5';
                btnConfirmarCredito.style.cursor = 'not-allowed';
                btnConfirmarCredito.className = 'btn-enviar';
            }
            
            validarCamposCreditoParcial();
            
        } else {
            document.getElementById('modalMensaje').innerHTML = '';
            document.getElementById('modalMensaje').style.display = 'none';
            
            if (formTransferencia) {
                formTransferencia.style.display = 'none';
            }
            
            if (btnConfirmarTransferencia) btnConfirmarTransferencia.style.display = 'none';
            if (btnConfirmarCredito) {
                btnConfirmarCredito.style.display = 'block';
                btnConfirmarCredito.innerHTML = '<i class="fas fa-check"></i> Confirmar Crédito';
                btnConfirmarCredito.disabled = false;
                btnConfirmarCredito.title = '';
                btnConfirmarCredito.style.opacity = '1';
                btnConfirmarCredito.style.cursor = 'pointer';
                btnConfirmarCredito.className = 'btn-enviar';
            }
        }
    }
}

function validarCamposTransferencia() {
    const referencia = document.getElementById('referenciaTransferencia').value.trim();
    const archivo = document.getElementById('fileName').textContent;
    const btnConfirmar = document.getElementById('btnConfirmarTransferencia');
    
    if (btnConfirmar) {
        if (referencia && archivo && archivo !== 'Ningún archivo seleccionado') {
            btnConfirmar.disabled = false;
            btnConfirmar.title = '';
            btnConfirmar.style.opacity = '1';
            btnConfirmar.style.cursor = 'pointer';
        } else {
            btnConfirmar.disabled = true;
            btnConfirmar.title = 'Completa el número de referencia y sube el comprobante';
            btnConfirmar.style.opacity = '0.5';
            btnConfirmar.style.cursor = 'not-allowed';
        }
    }
}

function validarCamposCreditoParcial() {
    const referencia = document.getElementById('referenciaTransferencia').value.trim();
    const archivo = document.getElementById('fileName').textContent;
    const btnConfirmar = document.getElementById('btnConfirmarCredito');
    
    if (btnConfirmar) {
        if (referencia && archivo && archivo !== 'Ningún archivo seleccionado') {
            btnConfirmar.disabled = false;
            btnConfirmar.title = '';
            btnConfirmar.style.opacity = '1';
            btnConfirmar.style.cursor = 'pointer';
        } else {
            btnConfirmar.disabled = true;
            btnConfirmar.title = 'Completa el número de referencia y sube el comprobante del excedente';
            btnConfirmar.style.opacity = '0.5';
            btnConfirmar.style.cursor = 'not-allowed';
        }
    }
}

// ============================================
// FUNCIONES PARA CARGAR COMPROBANTES
// ============================================

function cargarComprobante(event) {
    const file = event.target.files[0];
    if (!file) return;
    
    if (file.size > 5 * 1024 * 1024) {
        mostrarNotificacion('⚠️ El archivo supera los 5 MB. Sube un archivo más pequeño.');
        event.target.value = '';
        document.getElementById('fileName').textContent = 'Ningún archivo seleccionado';
        comprobanteBase64 = null;
        comprobanteNombre = null;
        comprobanteTipo = null;
        return;
    }
    
    const tiposPermitidos = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
    if (!tiposPermitidos.includes(file.type)) {
        mostrarNotificacion('⚠️ Solo se permiten imágenes (JPG, PNG, WEBP, GIF) o PDF.');
        event.target.value = '';
        document.getElementById('fileName').textContent = 'Ningún archivo seleccionado';
        comprobanteBase64 = null;
        comprobanteNombre = null;
        comprobanteTipo = null;
        return;
    }
    
    const reader = new FileReader();
    reader.onload = function(e) {
        const base64String = e.target.result;
        const base64Limpio = base64String.split(',')[1] || base64String;
        
        comprobanteBase64 = base64Limpio;
        comprobanteNombre = file.name;
        comprobanteTipo = file.type;
        document.getElementById('fileName').textContent = file.name + ' (' + (file.size / 1024).toFixed(1) + ' KB)';
        
        const pagoSeleccionadoActual = pagoSeleccionado;
        if (pagoSeleccionadoActual === 'transferencia') {
            validarCamposTransferencia();
        } else if (pagoSeleccionadoActual === 'credito') {
            const esCreditoParcial = window._esCreditoParcial || false;
            if (esCreditoParcial) {
                validarCamposCreditoParcial();
            }
        }
    };
    reader.readAsDataURL(file);
}

function cargarComprobanteCredito(event) {
    const file = event.target.files[0];
    if (!file) return;
    
    if (file.size > 5 * 1024 * 1024) {
        mostrarNotificacion('⚠️ El archivo supera los 5 MB. Sube un archivo más pequeño.');
        event.target.value = '';
        document.getElementById('fileNameCredito').textContent = 'Ningún archivo seleccionado';
        comprobanteCreditoBase64 = null;
        comprobanteCreditoNombre = null;
        return;
    }
    
    const tiposPermitidos = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
    if (!tiposPermitidos.includes(file.type)) {
        mostrarNotificacion('⚠️ Solo se permiten imágenes (JPG, PNG, WEBP, GIF) o PDF.');
        event.target.value = '';
        document.getElementById('fileNameCredito').textContent = 'Ningún archivo seleccionado';
        comprobanteCreditoBase64 = null;
        comprobanteCreditoNombre = null;
        return;
    }
    
    const reader = new FileReader();
    reader.onload = function(e) {
        const base64String = e.target.result;
        const base64Limpio = base64String.split(',')[1] || base64String;
        
        comprobanteCreditoBase64 = base64Limpio;
        comprobanteCreditoNombre = file.name;
        document.getElementById('fileNameCredito').textContent = file.name + ' (' + (file.size / 1024).toFixed(1) + ' KB)';
        validarCamposCreditoPendiente();
    };
    reader.readAsDataURL(file);
}

document.addEventListener('DOMContentLoaded', function() {
    const refTransferencia = document.getElementById('referenciaTransferencia');
    if (refTransferencia) {
        refTransferencia.addEventListener('input', function() {
            if (pagoSeleccionado === 'transferencia') {
                validarCamposTransferencia();
            } else if (pagoSeleccionado === 'credito') {
                const esCreditoParcial = window._esCreditoParcial || false;
                if (esCreditoParcial) {
                    validarCamposCreditoParcial();
                }
            }
        });
    }
});

function calcularTotal() {
    let subtotal = 0;
    carrito.forEach(item => {
        // ⭐ ETAPA 4: La línea de envío ya viene con importe directo, sin descuento
        if (item.esEnvio) {
            subtotal += item.importe;
            return;
        }
        // ⭐ ETAPA 9: El item ya viene con precio calculado (precio del cliente)
        subtotal += item.precio * item.cantidad;
    });
    return subtotal + (subtotal * 0.16);
}
// ============================================
// FUNCIÓN PARA GENERAR PDF DEL COMPROBANTE
// ============================================

function generarPDFComprobante(datos) {
    try {
        console.log('📄 Generando PDF del comprobante...');

        const hoy = new Date();
        const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 
                       'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
        const fechaFormateada = `${hoy.getDate()} de ${meses[hoy.getMonth()]} de ${hoy.getFullYear()}`;

        let nombreAsesor = "Gabriel";
        if (clienteData && clienteData.asesor) {
            nombreAsesor = clienteData.asesor;
        }

        const tituloDocumento = 'Comprobante de Compra';
        const mensajeFooter = '¡Gracias por su preferencia!';
        const facturaFooter = datos.requiereFactura ? '<p><strong>✅ Factura solicitada</strong></p>' : '';

        let tablaProductos = '';
        datos.productos.forEach(producto => {
            let precioInfo = formatoMexicano(producto.precio);
            
            tablaProductos += `
                <tr>
                    <td>${producto.nombre}</td>
                    <td>${precioInfo}</td>
                    <td>${producto.cantidad}</td>
                    <td>${producto.descuento}%</td>
                    <td>${formatoMexicano(producto.importe)}</td>
                </tr>
            `;
        });

                     let infoCreditoHTML = '';
        if (datos.tipoPago === 'Crédito' || datos.tipoPago === 'Crédito Parcial') {
            const diasCredito = datos.diasCredito || 28;
            const anticipo = datos.anticipo || 0;
            const saldoPendiente = datos.saldoPendiente || datos.total;
            
            // ⭐ ETAPA 7 (fix): parsear la fecha de pago correctamente
            let fechaPago = '';
            if (datos.fechaPago) {
                let fechaPagoDate = null;
                
                if (datos.fechaPago instanceof Date) {
                    fechaPagoDate = datos.fechaPago;
                } else if (typeof datos.fechaPago === 'string' && datos.fechaPago.trim() !== '') {
                    const fechaStr = datos.fechaPago.trim();
                    // Formato DD/MM/YYYY
                    const match = fechaStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
                    if (match) {
                        fechaPagoDate = new Date(
                            parseInt(match[3]),
                            parseInt(match[2]) - 1,
                            parseInt(match[1])
                        );
                    } else {
                        const parsed = new Date(fechaStr);
                        if (!isNaN(parsed.getTime())) {
                            fechaPagoDate = parsed;
                        }
                    }
                }
                
                if (fechaPagoDate && !isNaN(fechaPagoDate.getTime())) {
                    fechaPago = fechaPagoDate.toLocaleDateString('es-MX', {
                        day: '2-digit',
                        month: 'long',
                        year: 'numeric'
                    });
                }
            }
            
            infoCreditoHTML = `
                <div class="info-credito">
                    <h3>Condiciones de Crédito</h3>
                    <p><strong>Anticipo recibido:</strong> ${formatoMexicano(anticipo)}</p>
                    <p><strong>Saldo pendiente:</strong> ${formatoMexicano(saldoPendiente)}</p>
                    <p><strong>Días de crédito:</strong> ${diasCredito} días</p>
                    ${fechaPago ? `<p><strong>Fecha de pago:</strong> ${fechaPago}</p>` : ''}
                    <p style="font-size: 12px; color: #856404; margin-top: 10px;">
                        ⚠️ El saldo pendiente deberá ser liquidado en la fecha establecida.
                    </p>
                </div>
            `;
        }

        let infoFacturaHTML = '';
        if (datos.requiereFactura && datos.datosFactura) {
            infoFacturaHTML = `
                <div class="info-factura">
                    <h3>Información de Facturación</h3>
                    <p><strong>Solicitud de factura:</strong> ✅ SÍ</p>
                    <p><strong>Folio para factura:</strong> ${datos.folio}</p>
                    <p><strong>Razón Social:</strong> ${datos.datosFactura.razonSocial || '---'}</p>
                    <p><strong>RFC:</strong> ${datos.datosFactura.rfc || '---'}</p>
                    <p style="font-size: 12px; color: #155724; margin-top: 10px;">
                        La factura será procesada según los datos fiscales proporcionados.
                    </p>
                </div>
            `;
        }

             // ⭐ ETAPA 7 (fix): Ya no se muestra la fecha de entrega programada en el comprobante
        let fechaEntregaHTML = '';

        let metodoPagoHTML = `<p><strong>Método de pago:</strong> ${datos.tipoPago.toUpperCase()}</p>`;

        const logoUrl = 'https://i.imgur.com/1T3PCYR.png';

        const htmlContent = `
<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { margin: 0; padding: 0; background: white; font-family: Arial, sans-serif; }
    .container { width: 100%; padding: 30px 40px; background: white; }
    .titulo-empresa { text-align: center; font-size: 20px; font-weight: bold; color: #000000; margin-bottom: 2px; }
    .rfc { text-align: center; font-size: 14px; color: #000000; margin-bottom: 15px; }
    .header { display: flex; justify-content: space-between; margin-bottom: 30px; padding-bottom: 20px; border-bottom: 2px solid #2a3990; }
    .logo { max-width: 150px; height: auto; }
    .folio { font-size: 18px; font-weight: bold; color: #2a3990; }
    .datos-cliente { margin-bottom: 20px; }
    .datos-cliente h3 { margin-bottom: 10px; color: #2a3990; }
    .datos-cliente p { margin: 3px 0; }
    .info-credito { background: #fff3cd; padding: 15px; border-radius: 8px; margin: 20px 0; border: 1px solid #ffeaa7; }
    .info-credito h3 { color: #856404; margin-top: 0; }
    .info-factura { background: #d4edda; padding: 15px; border-radius: 8px; margin: 20px 0; border: 1px solid #c3e6cb; }
    .info-factura h3 { color: #155724; margin-top: 0; }
    table { width: 100%; border-collapse: collapse; margin: 25px 0; font-size: 12px; }
    th { background: #2a3990; color: white; padding: 15px 8px; text-align: left; }
    td { padding: 12px 8px; border-bottom: 1px solid #e0e0e0; }
    .precio-personalizado { background-color: #e8f4fd; font-size: 10px; padding: 2px 5px; border-radius: 3px; margin-left: 5px; }
    .totales { margin-top: 30px; text-align: right; }
    .total-row { font-weight: bold; font-size: 16px; color: #2a3990; }
    .terminos { margin-top: 30px; padding: 15px; background: #f8f9fa; border-radius: 8px; font-size: 10px; color: #666; }
    .terminos h4 { margin: 0 0 8px 0; color: #2a3990; font-size: 11px; }
    .terminos p { margin: 3px 0; }
    .datos-bancarios { margin-top: 30px; padding: 15px; background: #f8f9fa; border-radius: 8px; font-size: 12px; color: #333; }
    .datos-bancarios h4 { margin: 0 0 8px 0; color: #2a3990; font-size: 13px; }
    .datos-bancarios p { margin: 3px 0; }
    .footer { margin-top: 40px; padding-top: 20px; font-size: 11px; color: #666; text-align: center; border-top: 1px solid #2a3990; }
    .footer .pro { color: #2a3990; }
    .footer .mx { color: #D4AF37; }
    @page { margin: 0; }
    @media print {
        body { margin: 0; padding: 0; }
        .container { padding: 20px; }
    }
</style>
</head>
<body>
<div class="container">
    
    <div class="titulo-empresa">PROCONSTRUCCIONMX SAS DE CV</div>
    <div class="rfc">RFC: PRO2605135X4</div>
    
    <div class="header">
        <div>
            <img src="${logoUrl}" alt="ProConstrucciónMX" class="logo">
        </div>
        <div style="text-align: right;">
            <p class="folio">${datos.folio}</p>
            <p>${fechaFormateada}</p>
            <p>${tituloDocumento}</p>
        </div>
    </div>
    
    <div class="datos-cliente">
        <h3>Datos del Cliente</h3>
        <p><strong>Nombre:</strong> ${datos.cliente.nombre}</p>
        <p><strong>Código:</strong> ${datos.cliente.codigo}</p>
        <p><strong>Asesor:</strong> ${nombreAsesor}</p>
        ${metodoPagoHTML}
    </div>
    
    ${infoCreditoHTML}
    ${infoFacturaHTML}
    ${fechaEntregaHTML}
    
    <table>
        <thead>
            <tr>
                <th>Producto</th>
                <th>Precio Unit.</th>
                <th>Cantidad</th>
                <th>Descuento</th>
                <th>Importe</th>
            </tr>
        </thead>
        <tbody>
            ${tablaProductos}
        </tbody>
    </table>
    
       <div class="totales">
        ${datos.subtotalSinDescuento !== undefined && datos.descuentoTotal !== undefined ? `
            <p><strong>Importe base:</strong> ${formatoMexicano(datos.subtotalSinDescuento * 1.16)}</p>
            <p><strong>Descuento aplicado:</strong> -${formatoMexicano(datos.descuentoTotal * 1.16)}</p>
        ` : ''}
        <p><strong>Subtotal:</strong> ${formatoMexicano(datos.subtotal)}</p>
        <p><strong>IVA (16%):</strong> ${formatoMexicano(datos.iva)}</p>
        <p class="total-row"><strong>Total a pagar:</strong> ${formatoMexicano(datos.total)}</p>
    </div>
    
    <div class="terminos">
        <h4>Condiciones comerciales</h4>
        <p>Precios en moneda nacional.</p>
        <p>Condiciones de pago: 100% al solicitar el material</p>
        <p>Formas de pago: Transferencias Bancarias.</p>
        <p>Los precios están sujetos a cambios sin previo aviso.</p>
        <p>La entrega de productos se realiza a pie de camión, no incluye maniobras.</p>
        <p><strong>Vigencia de la cotización:</strong> cambios sin previo aviso.</p>
        <p>El cliente es responsable de verificar los productos al momento de la entrega, ya que una vez entregada y firmada la hoja de entrega, no se aceptarán cambios o devoluciones en productos dañados o incompletos.</p>
        <p>Los cambios y devoluciones solo son válidos en productos con daño de fábrica.</p>
        <p>Los productos que lleguen dañados deben reportarse de inmediato o no permitir la descarga, ya que después no serán válidos los cambios o devoluciones.</p>
    </div>
    
    <div class="datos-bancarios">
        <h4>Datos bancarios para depósitos</h4>
        <p><strong>PROCONSTRUCCIONMX SAS DE CV</strong></p>
        <p><strong>BANCO:</strong> BBVA</p>
        <p><strong>NÚMERO DE CUENTA:</strong> 0127744064</p>
        <p><strong>CUENTA CLABE:</strong> 012180001277440643</p>
    </div>
    
    <div class="footer">
        <p><strong><span class="pro">ProConstrucción</span><span class="mx">MX</span></strong></p>
        <p>📧 ventas@proconstruccionmx.com</p>
        <p>${mensajeFooter}</p>
        ${facturaFooter}
    </div>
    
</div>
</body>
</html>`;

        const ventana = window.open('', '_blank', 'width=800,height=600');
        if (ventana) {
            ventana.document.write(htmlContent);
            ventana.document.close();
            ventana.focus();
            
            setTimeout(() => {
                ventana.print();
            }, 1000);
            
            setTimeout(() => {
                ventana.close();
            }, 5000);
        } else {
            const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `Comprobante_${datos.folio}.html`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            mostrarNotificacion('⚠️ No se pudo abrir la ventana de impresión. Se descargó el archivo HTML.');
        }
        
        console.log('✅ PDF del comprobante generado');
        return true;
    } catch (error) {
        console.error('❌ Error al generar PDF:', error);
        mostrarNotificacion('❌ Error al generar el comprobante. Intenta de nuevo.');
        return false;
    }
}

// ============================================
// ENVIAR CORREO CON ADJUNTO (Fase 0.5)
// Ahora pasa por el Worker (/enviarCorreoVentas), no directo a Apps Script.
// ============================================
async function enviarCorreoConAdjuntoAppsScript(datos) {
    try {
        console.log('📧 Enviando correo con adjunto vía Worker...');
        console.log('📧 esLiquidacionCredito:', datos.esLiquidacionCredito);
        
        let productosTexto = '';
        if (datos.productos && datos.productos.length > 0) {
            productosTexto = 'Cant. | Producto | Precio | Dto.% | Importe\n';
            productosTexto += '-----|---------|--------|-------|--------\n';
            datos.productos.forEach(p => {
                const cantidad = p.cantidad || 0;
                const nombre = p.nombre || 'Sin nombre';
                const precio = Number(p.precio || 0).toFixed(2);
                const descuento = Number(p.descuento || 0);
                const importe = Number(p.importe || 0).toFixed(2);
                productosTexto += `${cantidad} | ${nombre} | $${precio} | ${descuento}% | $${importe}\n`;
            });
        } else {
            productosTexto = 'No hay productos en esta venta.';
        }
        
        let asunto = '';
        if (datos.esLiquidacionCredito) {
            asunto = `PAGO DE CREDITO - ${datos.folio} - ${datos.cliente.nombre}`;
        } else {
            asunto = `NUEVA VENTA WEB - ${datos.folio} - ${datos.cliente.nombre}`;
        }
        
        const payload = {
            asunto: asunto,
            folio: datos.folio || 'Sin folio',
            fecha: datos.fecha ? datos.fecha.toLocaleString('es-MX') : new Date().toLocaleString('es-MX'),
            cliente_nombre: datos.cliente ? datos.cliente.nombre : 'Sin nombre',
            tipo_pago: datos.tipoPago || 'No especificado',
            referencia: datos.referencia || 'N/A',
            comprobante_nombre: datos.comprobanteNombre || 'No adjunto',
            comprobanteBase64: datos.comprobante || null,
            comprobanteTipo: datos.comprobanteTipo || 'image/jpeg',
            productos_texto: productosTexto,
            subtotal: Number(datos.subtotal || 0).toFixed(2),
            iva: Number(datos.iva || 0).toFixed(2),
            total: Number(datos.total || 0).toFixed(2),
                        // ⭐ Fase 1B: Datos de crédito para el correo
            credito_pendiente: Number(datos.montoCredito || datos.creditoPendiente || 0).toFixed(2),
            monto_pago_excedente: Number(datos.anticipo || datos.montoPago || 0).toFixed(2),
            es_credito_parcial: datos.esCreditoParcial || false,
            dias_credito: datos.diasCredito || 0,
            fecha_pago: datos.fechaPago ? (typeof datos.fechaPago === 'string' ? datos.fechaPago : datos.fechaPago.toLocaleDateString('es-MX')) : '',
            anio: new Date().getFullYear(),
            direccion_nombre: datos.nombreDireccion || 'Sin nombre',
            direccion_calle: datos.direccion ? datos.direccion.calle : '',
            direccion_colonia: datos.direccion ? datos.direccion.colonia : '',
            direccion_alcaldia: datos.direccion ? datos.direccion.alcaldia : '',
            direccion_estado: datos.direccion ? datos.direccion.estado : '',
            direccion_cp: datos.direccion ? datos.direccion.cp : '',
            direccion_telefono: datos.direccion ? datos.direccion.telefono : '',
            direccion_recibe: datos.direccion ? datos.direccion.nombreRecibe : '',
            fecha_entrega: window.fechaEntregaSeleccionada ? window.fechaEntregaSeleccionada.texto : '',
            requiere_factura: datos.requiereFactura || false,
            factura_razon_social: datos.datosFactura ? datos.datosFactura.razonSocial : '',
            factura_rfc: datos.datosFactura ? datos.datosFactura.rfc : '',
            esLiquidacionCredito: datos.esLiquidacionCredito || false,
            idVentaOriginal: datos.idVentaOriginal || null
        };
        
        console.log('📤 Enviando a Worker /enviarCorreoVentas');
        
        const response = await fetchAutenticado(`${WORKER_URL}/enviarCorreoVentas`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify(payload)
        });
        
        const result = await response.json();
        
        if (result.success) {
            console.log('✅ Correo enviado correctamente vía Worker');
            return { success: true };
        } else {
            console.error('❌ El Worker rechazó el envío del correo:', result.error);
            return { success: false, error: result.error };
        }
        
    } catch (error) {
        console.error('❌ Error al enviar correo con adjunto:', error);
        return { success: false, error: error.toString() };
    }
}

// ============================================
// PROCESAMIENTO DE PAGOS
// ============================================

// ============================================
// PROCESAR PAGO POR TRANSFERENCIA (Fase 1A)
// Ahora llama a /crearPedido con solo [{clave, cantidad}].
// El servidor recalcula precios, descuentos, peso y total.
// ============================================
async function procesarPagoTransferencia() {
    const referencia = document.getElementById('referenciaTransferencia').value.trim();
    
    if (!referencia) {
        mostrarMensajeModal('error', '⚠️ El número de referencia o folio de transferencia es obligatorio.');
        return;
    }
    
    if (!comprobanteBase64) {
        mostrarMensajeModal('error', '⚠️ Por favor, sube el comprobante de transferencia.');
        return;
    }
    
    if (!window.datosEnvio || !window.datosEnvio.mapsUrl || window.datosEnvio.mapsUrl === 'No proporcionado') {
        mostrarMensajeModal('error', '⚠️ La URL de Google Maps es obligatoria. Por favor, proporciona la ubicación exacta.');
        return;
    }
    
    if (requiereFactura && !datosFacturaSeleccionados) {
        mostrarMensajeModal('error', '⚠️ Por favor, selecciona una razón social para facturar.');
        return;
    }
    
    const btn = document.getElementById('btnConfirmarTransferencia');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="loading-spinner"></span> Procesando...';
    }
    
    try {
                      // 1. Construir items: clave, cantidad, proveedorElegido y línea de envío
        // ⭐ ETAPA 4: Incluir la línea de envío como un item más
        const items = carrito.map(item => {
            if (item.esEnvio) {
                return {
                    clave: '__ENVIO__',
                    cantidad: 1,
                    proveedor: item.proveedorElegido || '',
                    esEnvio: true,
                    monto: item.importe,
                    proveedoresQueCobran: item.proveedoresQueCobran || []
                };
            }
            return {
                clave: item.clave,
                cantidad: item.cantidad,
                proveedor: item.proveedorElegido || ''
            };
        });
        
        // 2. Construir body para /crearPedido
        const body = {
    items: items,
    metodoPago: 'Transferencia',
    nombreDireccion: window.datosEnvio ? window.datosEnvio.nombreDireccion || 'Sin nombre' : 'Sin nombre',
    requiereFactura: requiereFactura,
    razonSocialFactura: datosFacturaSeleccionados ? datosFacturaSeleccionados.razonSocial : '',
    fechaEntrega: window.fechaEntregaSeleccionada ? window.fechaEntregaSeleccionada.iso : '',
    alcaldia: window.direccionInicialSeleccionada ? window.direccionInicialSeleccionada.alcaldia : (window.datosEnvio ? window.datosEnvio.alcaldia : '')
};
        
        // 3. Llamar al Worker
        const response = await fetchAutenticado(`${WORKER_URL}/crearPedido`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify(body)
        });
        
        const result = await response.json();
        console.log('📥 Respuesta de /crearPedido:', result);
        
        // 4. Verificar resultado
        if (!result.success) {
            mostrarMensajeModal('error', '❌ ' + (result.error || 'Error al crear el pedido.'));
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-paper-plane"></i> Confirmar Compra';
            }
            return;
        }
        
        // 5. Construir datosVenta con los datos del SERVIDOR
        //    (para el PDF, el correo y el mensaje de éxito)
    const productosParaPDF = result.productos.map(p => ({
    nombre: p.nombre,
    cantidad: p.cantidad,
    precio: p.precio,
    precioBase: p.precioBase,           // ⭐ ETAPA 9
    descuento: p.descuento,
    descuentoMonto: p.descuentoMonto,   // ⭐ ETAPA 9
    tipoCalculo: p.tipoCalculo,         // ⭐ ETAPA 9
    importe: p.importe
}));

// ⭐ ETAPA 9: Calcular subtotalSinDescuento y descuentoTotal usando precioBase
let subtotalSinDescuentoPDF = 0;
let descuentoTotalPDF = 0;
productosParaPDF.forEach(p => {
    const precioBaseItem = p.precioBase !== undefined ? p.precioBase : p.precio;
    const descuentoMontoItem = p.descuentoMonto !== undefined 
        ? p.descuentoMonto 
        : (precioBaseItem * (p.descuento / 100));
    
    subtotalSinDescuentoPDF += precioBaseItem * p.cantidad;
    descuentoTotalPDF += descuentoMontoItem * p.cantidad;
});
        
        const datosVenta = {
            folio: result.folio,
            fecha: new Date(),
            cliente: result.cliente,
            direccion: window.datosEnvio || null,
            productos: productosParaPDF,
            total: result.total,
            subtotal: result.subtotal,
            iva: result.iva,
            subtotalSinDescuento: subtotalSinDescuentoPDF,   // ⭐ ETAPA 6 (fix)
            descuentoTotal: descuentoTotalPDF,               // ⭐ ETAPA 6 (fix)
            tipoPago: 'Transferencia',
            referencia: referencia,
            comprobante: comprobanteBase64,
            comprobanteNombre: comprobanteNombre,
            comprobanteTipo: comprobanteTipo,
            sucursal: SUCURSAL_WEB,
            nombreDireccion: window.datosEnvio ? window.datosEnvio.nombreDireccion || 'Sin nombre' : 'Sin nombre',
            requiereFactura: requiereFactura,
            datosFactura: datosFacturaSeleccionados,
            montoPago: result.total,
            montoCredito: 0,
            estadoPago: result.estadoPago || 'Validando pago',
            esCreditoParcial: false,
            diasCredito: 0,
            fechaPago: null,
            saldoPendiente: 0,
            anticipo: result.total
        };
        
        // 6. Enviar correo con adjunto (vía Worker)
        await enviarCorreoConAdjuntoAppsScript(datosVenta);
        
        // 7. Generar PDF del comprobante
        generarPDFComprobante(datosVenta);
        
        // 8. Mostrar mensaje de éxito
        let mensajeExito = `
            ✅ ¡Compra realizada con éxito!<br>
            <strong>Folio:</strong> ${result.folio}<br>
            <strong>Total:</strong> ${formatoMexicano(result.total)}<br>
            <strong>Método:</strong> Transferencia<br>
            <strong>Referencia:</strong> ${referencia}<br>
        `;
        
        if (window.fechaEntregaSeleccionada) {
            mensajeExito += `<strong>📅 Entrega programada:</strong> ${window.fechaEntregaSeleccionada.texto}<br>`;
        }
        
        if (requiereFactura) {
            mensajeExito += `<strong>Factura:</strong> Sí - ${datosFacturaSeleccionados ? datosFacturaSeleccionados.razonSocial : 'N/A'}<br>`;
        } else {
            mensajeExito += `<strong>Factura:</strong> No<br>`;
        }
        
        mensajeExito += `<br>Se ha descargado el comprobante en formato PDF.<br>Se ha enviado un correo a ventas@proconstruccionmx.com con los detalles.`;
        
        mostrarMensajeModal('exito', mensajeExito);
        
        // 9. Limpiar carrito y estado
        carrito = [];
        renderizarCarrito();
        window.datosEnvio = null;
        window.fechaEntregaSeleccionada = null;
        window._infoCredito = null;
        window._esCreditoParcial = false;
        window._montoPago = 0;
        window._montoCredito = 0;
        window._puedeUsarCredito = false;
        window._montoExcedente = 0;
        infoCreditoCalculado = null;
        
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-paper-plane"></i> Confirmar Compra';
        }
        
        // 10. Recargar historial después de 8 segundos
        setTimeout(() => {
            cerrarModalPago();
            cargarHistorialCompras();
        }, 8000);
        
    } catch (error) {
        console.error('Error al procesar pago:', error);
        mostrarMensajeModal('error', '❌ Error al procesar el pago. Por favor, intenta de nuevo o contacta a tu asesor.');
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-paper-plane"></i> Confirmar Compra';
        }
    }
}

// ============================================
// PROCESAR PAGO A CRÉDITO (Fase 1B)
// Ahora llama a /crearPedido con metodoPago: 'Credito'.
// El servidor recalcula todo (crédito total o parcial).
// ============================================
async function procesarPagoCredito() {
    const total = calcularTotal();
    
    // Validaciones previas
    if (!window.datosEnvio || !window.datosEnvio.mapsUrl || window.datosEnvio.mapsUrl === 'No proporcionado') {
        mostrarMensajeModal('error', '⚠️ La URL de Google Maps es obligatoria. Por favor, proporciona la ubicación exacta.');
        return;
    }
    
    if (requiereFactura && !datosFacturaSeleccionados) {
        mostrarMensajeModal('error', '⚠️ Por favor, selecciona una razón social para facturar.');
        return;
    }
    
    // Para crédito parcial, validar referencia y comprobante del excedente
    const esCreditoParcial = window._esCreditoParcial || false;
    const montoExcedente = window._montoExcedente || 0;
    
    if (esCreditoParcial && montoExcedente > 0) {
        const referencia = document.getElementById('referenciaTransferencia').value.trim();
        if (!referencia) {
            mostrarMensajeModal('error', '⚠️ Para el crédito parcial, debes ingresar el número de referencia o folio de transferencia del excedente.');
            return;
        }
        if (!comprobanteBase64) {
            mostrarMensajeModal('error', '⚠️ Para el crédito parcial, debes subir el comprobante de transferencia del excedente.');
            return;
        }
    }
    
    const btn = document.getElementById('btnConfirmarCredito');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="loading-spinner"></span> Procesando...';
    }
    
    try {
                       // 1. Construir items: clave, cantidad, proveedorElegido y línea de envío
        // ⭐ ETAPA 4: Incluir la línea de envío como un item más
        const items = carrito.map(item => {
            if (item.esEnvio) {
                return {
                    clave: '__ENVIO__',
                    cantidad: 1,
                    proveedor: item.proveedorElegido || '',
                    esEnvio: true,
                    monto: item.importe,
                    proveedoresQueCobran: item.proveedoresQueCobran || []
                };
            }
            return {
                clave: item.clave,
                cantidad: item.cantidad,
                proveedor: item.proveedorElegido || ''
            };
        });
        
        // 2. Construir body para /crearPedido
        const body = {
    items: items,
    metodoPago: 'Credito',
    nombreDireccion: window.datosEnvio ? window.datosEnvio.nombreDireccion || 'Sin nombre' : 'Sin nombre',
    requiereFactura: requiereFactura,
    razonSocialFactura: datosFacturaSeleccionados ? datosFacturaSeleccionados.razonSocial : '',
    fechaEntrega: window.fechaEntregaSeleccionada ? window.fechaEntregaSeleccionada.iso : '',
    alcaldia: window.direccionInicialSeleccionada ? window.direccionInicialSeleccionada.alcaldia : (window.datosEnvio ? window.datosEnvio.alcaldia : '')
};
        
        // 3. Llamar al Worker
        const response = await fetchAutenticado(`${WORKER_URL}/crearPedido`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify(body)
        });
        
        const result = await response.json();
        console.log('📥 Respuesta de /crearPedido (Crédito):', result);
        
        // 4. Verificar resultado
        if (!result.success) {
            mostrarMensajeModal('error', '❌ ' + (result.error || 'Error al crear el pedido a crédito.'));
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-check"></i> Confirmar Crédito';
            }
            return;
        }
        
        // 5. Construir datosVenta con los datos del SERVIDOR
       const productosParaPDF = result.productos.map(p => ({
    nombre: p.nombre,
    cantidad: p.cantidad,
    precio: p.precio,
    precioBase: p.precioBase,           // ⭐ ETAPA 9
    descuento: p.descuento,
    descuentoMonto: p.descuentoMonto,   // ⭐ ETAPA 9
    tipoCalculo: p.tipoCalculo,         // ⭐ ETAPA 9
    importe: p.importe
}));

// ⭐ ETAPA 9: Calcular subtotalSinDescuento y descuentoTotal usando precioBase
let subtotalSinDescuentoPDF = 0;
let descuentoTotalPDF = 0;
productosParaPDF.forEach(p => {
    const precioBaseItem = p.precioBase !== undefined ? p.precioBase : p.precio;
    const descuentoMontoItem = p.descuentoMonto !== undefined 
        ? p.descuentoMonto 
        : (precioBaseItem * (p.descuento / 100));
    
    subtotalSinDescuentoPDF += precioBaseItem * p.cantidad;
    descuentoTotalPDF += descuentoMontoItem * p.cantidad;
});
        
        const datosVenta = {
            folio: result.folio,
            fecha: new Date(),
            cliente: result.cliente,
            direccion: window.datosEnvio || null,
            productos: productosParaPDF,
            total: result.total,
            subtotal: result.subtotal,
            iva: result.iva,
            subtotalSinDescuento: subtotalSinDescuentoPDF,   // ⭐ ETAPA 6 (fix)
            descuentoTotal: descuentoTotalPDF,               // ⭐ ETAPA 6 (fix)
            tipoPago: result.esCreditoParcial ? 'Crédito Parcial' : 'Crédito',
            diasCredito: result.diasCredito || DIAS_CREDITO_FIJO,
            anticipo: result.esCreditoParcial ? result.montoPagoExcedente : 0,
            saldoPendiente: result.creditoPendiente,
            fechaPago: result.fechaPago ? new Date(result.fechaPago) : null,
            sucursal: SUCURSAL_WEB,
            nombreDireccion: window.datosEnvio ? window.datosEnvio.nombreDireccion || 'Sin nombre' : 'Sin nombre',
            requiereFactura: requiereFactura,
            datosFactura: datosFacturaSeleccionados,
            montoPago: result.esCreditoParcial ? result.montoPagoExcedente : 0,
            montoCredito: result.creditoPendiente,
            estadoPago: result.estadoPago,
            esCreditoParcial: result.esCreditoParcial,
            referencia: esCreditoParcial ? document.getElementById('referenciaTransferencia').value.trim() : 'CRÉDITO',
            comprobante: esCreditoParcial ? comprobanteBase64 : null,
            comprobanteNombre: esCreditoParcial ? comprobanteNombre : null,
            comprobanteTipo: esCreditoParcial ? comprobanteTipo : null
        };
        
                // 6. ⭐ FASE 1C: Solicitar al servidor que genere el token y envíe el correo
        try {
            const fechaCompraStr = new Date().toLocaleDateString('es-MX', {
                day: '2-digit',
                month: 'long',
                year: 'numeric'
            });
            const fechaPagoStr = result.fechaPago || '';
            
            const productosParaEmail = productosParaPDF.map(p => ({
                nombre: p.nombre,
                cantidad: p.cantidad,
                importe: p.importe
            }));
            
            const responseToken = await fetchAutenticado(`${WORKER_URL}/guardarTokenCompraCredito`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'text/plain;charset=utf-8',
                },
                body: JSON.stringify({
                    folio: result.folio,
                    codigoCliente: clienteData.codigo,
                    // ⭐ NO enviamos token: el servidor lo genera
                    email: clienteData.correo,
                    nombre: clienteData.nombre,
                    fechaCompra: fechaCompraStr,
                    total: result.total,
                    productos: productosParaEmail,
                    fechaPago: fechaPagoStr,
                    diasCredito: result.diasCredito || DIAS_CREDITO_FIJO,
                    anticipo: result.esCreditoParcial ? result.montoPagoExcedente : 0,
                    saldoPendiente: result.creditoPendiente
                })
            });
            
            const resultToken = await responseToken.json();
            console.log('📧 Resultado guardarTokenCompraCredito:', resultToken);
            
            if (resultToken.token) {
                console.log('✅ Token generado por el servidor:', resultToken.token.substring(0, 10) + '...');
            } else {
                console.warn('⚠️ El servidor no devolvió token');
            }
            
            if (resultToken.correoEnviado) {
                console.log('✅ Correo de confirmación de crédito enviado al cliente');
            } else {
                console.warn('⚠️ El correo de confirmación no se pudo enviar, pero la venta fue registrada');
            }
        } catch (tokenError) {
            console.error('⚠️ Error al solicitar token de confirmación (no bloquea la venta):', tokenError);
        }
        
        // 7. Enviar correo con adjunto (vía Worker)
        await enviarCorreoConAdjuntoAppsScript(datosVenta);
        
        // 8. Generar PDF del comprobante
        generarPDFComprobante(datosVenta);
        
        // 9. Mostrar mensaje de éxito
        let mensajeExito = `
            ✅ ¡Crédito ${result.esCreditoParcial ? 'parcial' : ''} aprobado!<br>
            <strong>Folio:</strong> ${result.folio}<br>
            <strong>Total:</strong> ${formatoMexicano(result.total)}<br>
            <strong>Días de crédito:</strong> ${result.diasCredito || DIAS_CREDITO_FIJO} días fijos<br>
            <strong>Fecha de pago:</strong> ${result.fechaPago || 'No definida'}<br>
        `;
        
        if (window.fechaEntregaSeleccionada) {
            mensajeExito += `<strong>📅 Entrega programada:</strong> ${window.fechaEntregaSeleccionada.texto}<br>`;
        }
        
        if (result.esCreditoParcial) {
            mensajeExito += `
                <strong>Monto pagado (excedente):</strong> ${formatoMexicano(result.montoPagoExcedente)}<br>
                <strong>Monto a crédito:</strong> ${formatoMexicano(result.creditoPendiente)}<br>
                <strong>Referencia excedente:</strong> ${document.getElementById('referenciaTransferencia').value.trim() || 'N/A'}<br>
                <span style="color:#92400e;font-size:0.9rem;">⚠️ El saldo a crédito deberá ser liquidado en ${result.diasCredito || DIAS_CREDITO_FIJO} días.</span><br>
            `;
        }
        
        if (requiereFactura) {
            mensajeExito += `<strong>Factura:</strong> Sí - ${datosFacturaSeleccionados ? datosFacturaSeleccionados.razonSocial : 'N/A'}<br>`;
        } else {
            mensajeExito += `<strong>Factura:</strong> No<br>`;
        }
        
        mensajeExito += `<br>Se ha descargado el comprobante en formato PDF.<br>Se ha enviado un correo a ventas@proconstruccionmx.com con los detalles.`;
        
        if (result.esCreditoParcial) {
            mensajeExito += `<br><span style="color:#92400e;font-size:0.9rem;">✅ El excedente ha sido pagado. El resto queda a crédito.</span>`;
        }
        
        mostrarMensajeModal('exito', mensajeExito);
        
        // 10. Limpiar carrito y estado
        carrito = [];
        renderizarCarrito();
        window.datosEnvio = null;
        window.fechaEntregaSeleccionada = null;
        window._infoCredito = null;
        window._esCreditoParcial = false;
        window._montoPago = 0;
        window._montoCredito = 0;
        window._puedeUsarCredito = false;
        window._montoExcedente = 0;
        infoCreditoCalculado = null;
        
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-check"></i> Confirmar Crédito';
        }
        
        // 11. Recargar historial después de 8 segundos
        setTimeout(() => {
            cerrarModalPago();
            cargarHistorialCompras();
        }, 8000);
        
    } catch (error) {
        console.error('Error al procesar crédito:', error);
        mostrarMensajeModal('error', '❌ Error al procesar el crédito. Por favor, intenta de nuevo o contacta a tu asesor.');
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-check"></i> Confirmar Crédito';
        }
    }
}

// ============================================
// FUNCIONES PARA GUARDAR EN ESTADÍSTICAS
// ============================================

async function guardarVentaEnEstadisticas(datos) {
    try {
        console.log('📊 Guardando venta en estadísticas...');
        console.log('📊 Tipo de pago:', datos.tipoPago);
        console.log('📊 Monto pago:', datos.montoPago);
        console.log('📊 Monto crédito:', datos.montoCredito);
        console.log('📊 Productos:', datos.productos.length);
        
        const fechaFormateada = datos.fecha.toLocaleString('es-MX', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        });
        
        for (const producto of datos.productos) {
            let precioCompra = 0;
            let ganancia = 0;
            
            const productoCompleto = productosGlobales.find(p => p.clave === producto.clave);
            if (productoCompleto) {
                precioCompra = productoCompleto.precioCompra || 0;
                const costoTotal = precioCompra * producto.cantidad;
                ganancia = producto.importe - costoTotal;
            }
            
            let creditoPendiente = 0;
            let montoPagado = 0;
            let diasCredito = 0;
            let fechaPago = '';
            
            const esCredito = datos.tipoPago === 'Crédito' || datos.tipoPago === 'Crédito Parcial';
            
            if (esCredito) {
                if (producto._tipo === 'credito') {
                    if (datos.total > 0 && datos.montoCredito > 0) {
                        const proporcion = producto.importe / datos.total;
                        creditoPendiente = datos.montoCredito * proporcion;
                    } else {
                        creditoPendiente = producto.importe;
                    }
                    montoPagado = 0;
                    diasCredito = datos.diasCredito || DIAS_CREDITO_FIJO;
                    fechaPago = datos.fechaPago ? datos.fechaPago.toLocaleDateString('es-MX') : '';
                } else if (producto._tipo === 'pago') {
                    creditoPendiente = 0;
                    montoPagado = producto.importe;
                } else {
                    creditoPendiente = producto.importe;
                    montoPagado = 0;
                    diasCredito = datos.diasCredito || DIAS_CREDITO_FIJO;
                    fechaPago = datos.fechaPago ? datos.fechaPago.toLocaleDateString('es-MX') : '';
                }
            } else {
                creditoPendiente = 0;
                montoPagado = 0;
                diasCredito = 0;
                fechaPago = '';
            }
            
            const filaProducto = [
                fechaFormateada,
                datos.folio,
                producto.nombre,
                producto.cantidad,
                producto.importe.toFixed(2),
                ganancia.toFixed(2),
                '',
                creditoPendiente.toFixed(2),
                montoPagado.toFixed(2),
                diasCredito,
                fechaPago,
                datos.sucursal
            ];
            
            console.log(`📝 Guardando producto: ${producto.nombre}, crédito: ${creditoPendiente}, pagado: ${montoPagado}, días: ${diasCredito}, fechaPago: ${fechaPago}`);
            await guardarFilaGoogleSheets(HOJA_EST_PRODUCTOS, filaProducto);
        }
        
        const facturaTexto = datos.requiereFactura ? 'SÍ' : 'NO';
        const formaPago = datos.tipoPago === 'Transferencia' ? 'Transferencia bancaria' :
                          datos.tipoPago === 'Crédito' ? 'Crédito' :
                          datos.tipoPago === 'Crédito Parcial' ? 'Crédito parcial' : datos.tipoPago;
        const tipoPago = datos.tipoPago === 'Crédito' || datos.tipoPago === 'Crédito Parcial' ? 'Pago diferido en parcialidades' : 'Pago en una sola exhibición';
        const estadoPago = datos.estadoPago || (datos.tipoPago === 'Crédito' ? 'En preparación' : 'Validando pago');
        const nombreDireccion = datos.nombreDireccion || 'Sin nombre';
        
        let razonSocialFactura = '';
        if (datos.requiereFactura && datos.datosFactura) {
            razonSocialFactura = datos.datosFactura.razonSocial || '';
        }
        
        let creditoPendienteTotal = datos.montoCredito || 0;
        let montoPagadoTotal = datos.montoPago || 0;
        
        if (datos.tipoPago === 'Transferencia') {
            creditoPendienteTotal = 0;
            montoPagadoTotal = 0;
        }
        
        if (datos.tipoPago === 'Crédito' && !datos.esCreditoParcial) {
            creditoPendienteTotal = datos.total;
            montoPagadoTotal = 0;
        }
        
        if (datos.esLiquidacionCredito) {
            console.log('📝 Es liquidación de crédito, no se guarda en Clientes');
            console.log('✅ Liquidación de crédito registrada correctamente');
            return;
        }
        
        let fechaEntregaFormateada = '';
        if (window.fechaEntregaSeleccionada && window.fechaEntregaSeleccionada.iso) {
            const [y, m, d] = window.fechaEntregaSeleccionada.iso.split('-');
            fechaEntregaFormateada = `${d}/${m}/${y}`;
        }
        
        const filaCliente = [
            fechaFormateada,
            datos.folio,
            datos.cliente.codigo,
            datos.cliente.nombre,
            datos.total.toFixed(2),
            creditoPendienteTotal.toFixed(2),
            montoPagadoTotal.toFixed(2),
            facturaTexto,
            datos.sucursal,
            formaPago,
            tipoPago,
            '',
            estadoPago,
            nombreDireccion,
            razonSocialFactura,
            '',
            fechaEntregaFormateada
        ];
        
        console.log(`📝 Guardando cliente: ${datos.cliente.nombre}, total: ${datos.total}, crédito: ${creditoPendienteTotal}, pagado: ${montoPagadoTotal}, entrega: ${fechaEntregaFormateada}`);
        await guardarFilaGoogleSheets(HOJA_EST_CLIENTES, filaCliente);
        
        console.log('✅ Venta guardada en estadísticas correctamente');
        
    } catch (error) {
        console.error('❌ Error al guardar en estadísticas:', error);
        throw error;
    }
}

// ============================================
// FUNCIONES PARA "MIS COMPRAS"
// ============================================

// ============================================
// CARGA DE HISTORIAL DE COMPRAS (Fase 0.3)
// ============================================
async function cargarHistorialCompras() {
    try {
        console.log('📥 Cargando historial de compras...');
        
        // 1. Cargar ventas (cabecera) del cliente
        const urlClientes = `${WORKER_URL}/leer?tipo=estadisticas-clientes`;
        const responseClientes = await fetchAutenticado(urlClientes);
        const dataClientes = await responseClientes.json();
        
        if (!dataClientes.success) {
            console.error('❌ No se pudieron cargar las ventas:', dataClientes.error);
            renderizarHistorialVacio();
            return;
        }
        
        const ventasDelCliente = dataClientes.ventas || [];
        
        if (ventasDelCliente.length === 0) {
            renderizarHistorialVacio();
            return;
        }
        
        // 2. Cargar líneas de producto del cliente
        const urlProductos = `${WORKER_URL}/leer?tipo=estadisticas-productos`;
        const responseProductos = await fetchAutenticado(urlProductos);
        const dataProductos = await responseProductos.json();
        
        if (!dataProductos.success) {
            console.error('❌ No se pudieron cargar los productos:', dataProductos.error);
            renderizarHistorialVacio();
            return;
        }
        
        const productosDelCliente = dataProductos.productos || [];
        
        // 3. Agrupar productos por folio
        const productosPorVenta = new Map();
        const contadorProductos = new Map();
        
        productosDelCliente.forEach(p => {
            const folio = p.folio;
            
            if (!productosPorVenta.has(folio)) {
                productosPorVenta.set(folio, []);
            }
            productosPorVenta.get(folio).push({
                nombre: p.producto,
                cantidad: p.cantidad,
                importe: p.importe
            });
            
            // Contador para "productos más comprados"
            if (contadorProductos.has(p.producto)) {
                const data = contadorProductos.get(p.producto);
                data.cantidad += p.cantidad;
                data.veces++;
                data.totalImporte += p.importe;
            } else {
                contadorProductos.set(p.producto, {
                    nombre: p.producto,
                    cantidad: p.cantidad,
                    veces: 1,
                    totalImporte: p.importe
                });
            }
        });
        
        // 4. Construir el array de historialVentas
        historialVentas = [];
        
        ventasDelCliente.forEach(v => {
            const folio = v.folio;
            const productos = productosPorVenta.get(folio) || [];
            const subtotal = productos.reduce((sum, p) => sum + p.importe, 0);
            
            // Parsear la fecha
            const fechaObj = parseFechaGoogleSheets(v.fecha);
            
            // Procesar fecha de entrega (columna R)
            let fechaEntregaStr = '';
            if (v.fechaEntrega) {
                if (typeof v.fechaEntrega === 'object' && v.fechaEntrega.getTime) {
                    try {
                        fechaEntregaStr = v.fechaEntrega.toLocaleDateString('es-MX', {
                            day: '2-digit', month: '2-digit', year: 'numeric'
                        });
                    } catch (e) {}
                } else if (typeof v.fechaEntrega === 'string' && v.fechaEntrega.includes('Date(')) {
                    const nums = v.fechaEntrega.replace('Date(', '').replace(')', '').split(',').map(n => parseInt(n));
                    if (nums.length >= 3 && !isNaN(nums[0])) {
                        fechaEntregaStr = String(nums[2]).padStart(2,'0') + '/' + 
                                           String(nums[1]+1).padStart(2,'0') + '/' + 
                                           nums[0];
                    }
                } else if (typeof v.fechaEntrega === 'string' && v.fechaEntrega.trim() !== '') {
                    fechaEntregaStr = v.fechaEntrega.trim();
                }
            }
            
            const estatusPago = String(v.estatusPago || '').trim();
            const validado = estatusPago.toUpperCase() === 'VALIDADO';
            
            // Buscar días de crédito y fecha de pago en los productos
            let diasCreditoVenta = 0;
            let fechaPagoVenta = null;
            productosDelCliente.forEach(p => {
                if (p.folio === folio) {
                    if (p.diasCredito && p.diasCredito > 0) diasCreditoVenta = p.diasCredito;
                    if (p.fechaPago && !fechaPagoVenta) fechaPagoVenta = p.fechaPago;
                }
            });
            
            historialVentas.push({
                idVenta: folio,
                fecha: v.fecha,
                fechaObj: fechaObj,
                total: v.total,
                estado: v.estatus || 'Validando pago',
                codigoCliente: v.codigoCliente,
                tipoPago: v.formaPago || v.tipoPago || '',
                saldoPendiente: v.creditoPendiente,
                montoPagado: v.montoPagado,
                anticipo: v.montoPagado,
                estatusPago: estatusPago,
                validado: validado,
                fechaEntrega: fechaEntregaStr,
                productos: productos,
                subtotal: subtotal,
                iva: subtotal * 0.16,
                totalConIva: subtotal * 1.16,
                fechaPago: fechaPagoVenta,
                diasCredito: diasCreditoVenta
            });
        });
        
        // 5. Ordenar por fecha descendente
        historialVentas.sort((a, b) => {
            const fechaA = a.fechaObj || parseFechaGoogleSheets(a.fecha);
            const fechaB = b.fechaObj || parseFechaGoogleSheets(b.fecha);
            if (!fechaA && !fechaB) return 0;
            if (!fechaA) return 1;
            if (!fechaB) return -1;
            return fechaB - fechaA;
        });
        
        // 6. Productos más comprados
        productosMasComprados = Array.from(contadorProductos.values());
        productosMasComprados.sort((a, b) => b.totalImporte - a.totalImporte);
        
        // 7. Poblar el select de años
        const anos = [...new Set(historialVentas.map(v => {
            const fecha = v.fechaObj || parseFechaGoogleSheets(v.fecha);
            return fecha ? fecha.getFullYear() : null;
        }).filter(a => a !== null))];
        
        const anoSelect = document.getElementById('filtroAno');
        if (anoSelect) {
            anoSelect.innerHTML = '<option value="todos">Todos los años</option>';
            anos.sort((a, b) => b - a);
            anos.forEach(ano => {
                const option = document.createElement('option');
                option.value = ano;
                option.textContent = ano;
                anoSelect.appendChild(option);
            });
        }
        
        // 8. Renderizar
        renderizarOrdenes();
        renderizarHistorialCompras();
        renderizarEstadisticasProductos();
        cargarCreditosPendientesConValidacion();
        
    } catch (error) {
        console.error('❌ Error al cargar historial de compras:', error);
        renderizarHistorialVacio();
    }
}

function renderizarOrdenes() {
    const container = document.getElementById('ordenesContent');
    if (!container) return;
    
    const hoy = new Date();
    const hace15Dias = new Date(hoy);
    hace15Dias.setDate(hace15Dias.getDate() - 15);
    
    const ordenesRecientes = historialVentas.filter(v => {
        const fecha = v.fechaObj || parseFechaGoogleSheets(v.fecha);
        if (!fecha) return false;
        return fecha >= hace15Dias;
    });
    
    if (ordenesRecientes.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-clock"></i>
                <h4>Sin órdenes recientes</h4>
                <p>No tienes compras en los últimos 15 días.</p>
            </div>
        `;
        return;
    }
    
    ordenesRecientes.sort((a, b) => {
        const fechaA = a.fechaObj || parseFechaGoogleSheets(a.fecha);
        const fechaB = b.fechaObj || parseFechaGoogleSheets(b.fecha);
        if (!fechaA && !fechaB) return 0;
        if (!fechaA) return 1;
        if (!fechaB) return -1;
        return fechaB - fechaA;
    });
    
    const estadoColors = {
        'Validando pago': '#f59e0b',
        'En preparación': '#3b82f6',
        'En camino': '#8b5cf6',
        'Entregado': '#10b981'
    };
    
    const estadoIcons = {
        'Validando pago': 'fa-clock',
        'En preparación': 'fa-box',
        'En camino': 'fa-truck',
        'Entregado': 'fa-check-circle'
    };
    
    let html = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.5rem; flex-wrap:wrap; gap:0.5rem;">
            <h3 style="margin:0; color:var(--primary-dark);">📦 Tus Órdenes Recientes</h3>
            <span style="font-size:0.85rem; color:var(--text-gray);">Últimos 15 días</span>
        </div>
        <div style="position:relative; padding-left: 2rem;">
    `;
    
    ordenesRecientes.forEach((venta, index) => {
        const estado = venta.estado || 'Validando pago';
        const color = estadoColors[estado] || '#6b7280';
        const icon = estadoIcons[estado] || 'fa-circle';
        const fecha = venta.fechaObj || parseFechaGoogleSheets(venta.fecha);
        const fechaFormateada = fecha ? fecha.toLocaleDateString('es-MX', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        }) : 'Fecha no disponible';
        
        if (index < ordenesRecientes.length - 1) {
            html += `<div style="position:absolute; left:10px; top:40px; bottom:0; width:2px; background:#e5e7eb;"></div>`;
        }
        
        html += `
                        <div style="position:relative; margin-bottom: 2rem; padding-left: 1.5rem; cursor:pointer;" onclick="verDetalleVenta('${escapeHtml(venta.idVenta)}')">
                <div style="position:absolute; left:-2px; top:5px; width:20px; height:20px; border-radius:50%; background:${color}; display:flex; align-items:center; justify-content:center; z-index:1; box-shadow: 0 0 0 4px rgba(255,255,255,0.8);">
                    <i class="fas ${icon}" style="color:white; font-size:10px;"></i>
                </div>
                <div style="background:white; border-radius:12px; padding:1.2rem 1.5rem; box-shadow:0 2px 8px rgba(0,0,0,0.04); border:1px solid #f3f4f6; transition:all 0.3s;" 
                     onmouseover="this.style.boxShadow='0 4px 16px rgba(0,0,0,0.08)';" 
                     onmouseout="this.style.boxShadow='0 2px 8px rgba(0,0,0,0.04)';">
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
                                                <div>
                            <span style="font-weight:700; color:var(--primary-dark); font-size:1.1rem;">${escapeHtml(venta.idVenta)}</span>
                            <span style="font-size:0.85rem; color:var(--text-gray); margin-left:0.5rem;">${fechaFormateada}</span>
                        </div>
                        <div>
                            <span style="display:inline-block; padding:0.2rem 1rem; border-radius:50px; font-size:0.75rem; font-weight:600; color:white; background:${color};">
                                ${estado}
                            </span>
                        </div>
                    </div>
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:0.5rem; flex-wrap:wrap; gap:0.5rem;">
                        <span style="font-size:0.9rem; color:var(--text-gray);">
                            <strong>${venta.productos.length}</strong> productos
                        </span>
                        <span style="font-weight:700; color:var(--primary-dark); font-size:1.1rem;">
                            ${formatoMexicano(venta.totalConIva || venta.total)}
                        </span>
                    </div>
                    ${venta.fechaEntrega ? `
                        <div style="margin-top:0.5rem; padding:0.4rem 0.8rem; background:#dcfce7; border-radius:8px; display:inline-block; font-size:0.8rem; color:#16a34a; font-weight:600;">
                            <i class="fas fa-truck"></i> Entrega programada: ${venta.fechaEntrega}
                        </div>
                    ` : ''}
                    <div style="margin-top:0.5rem; font-size:0.8rem; color:var(--text-gray);">
                        <i class="fas fa-chevron-right" style="font-size:0.7rem;"></i> Haz clic para ver detalles
                    </div>
                </div>
            </div>
        `;
    });
    
    html += `</div>`;
    container.innerHTML = html;
}

function renderizarHistorialCompras(filtroAno, filtroMes) {
    const container = document.getElementById('historialContent');
    if (!container) return;
    
    let ventasFiltradas = [...historialVentas];
    
    if (filtroAno && filtroAno !== 'todos') {
        const anoNum = parseInt(filtroAno);
        ventasFiltradas = ventasFiltradas.filter(v => {
            const fecha = v.fechaObj || parseFechaGoogleSheets(v.fecha);
            return fecha && fecha.getFullYear() === anoNum;
        });
    }
    
    if (filtroMes && filtroMes !== 'todos') {
        const mesNum = parseInt(filtroMes);
        ventasFiltradas = ventasFiltradas.filter(v => {
            const fecha = v.fechaObj || parseFechaGoogleSheets(v.fecha);
            return fecha && (fecha.getMonth() + 1) === mesNum;
        });
    }
    
    const totalPeriodo = ventasFiltradas.reduce((sum, v) => sum + (v.totalConIva || v.total), 0);
    
    if (ventasFiltradas.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-receipt"></i>
                <h4>Sin compras en este período</h4>
                <p>No hay registros de compras para los filtros seleccionados.</p>
            </div>
        `;
        return;
    }
    
    let html = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.5rem; flex-wrap:wrap; gap:0.5rem;">
            <h3 style="margin:0; color:var(--primary-dark);">📋 Historial de Compras</h3>
            <span style="font-weight:700; color:var(--primary-dark); font-size:1.1rem;">
                Total: ${formatoMexicano(totalPeriodo)}
            </span>
        </div>
        <div style="overflow-x:auto;">
            <table style="width:100%; border-collapse:collapse; font-size:0.9rem;">
                <thead>
                    <tr style="background:#f8f9fa;">
                        <th style="padding:0.8rem; text-align:left; font-weight:600; color:var(--primary-dark); border-bottom:2px solid #e2e8f0;">Folio</th>
                        <th style="padding:0.8rem; text-align:left; font-weight:600; color:var(--primary-dark); border-bottom:2px solid #e2e8f0;">Fecha</th>
                        <th style="padding:0.8rem; text-align:center; font-weight:600; color:var(--primary-dark); border-bottom:2px solid #e2e8f0;">Productos</th>
                        <th style="padding:0.8rem; text-align:right; font-weight:600; color:var(--primary-dark); border-bottom:2px solid #e2e8f0;">Total</th>
                        <th style="padding:0.8rem; text-align:center; font-weight:600; color:var(--primary-dark); border-bottom:2px solid #e2e8f0;">Estatus</th>
                        <th style="padding:0.8rem; text-align:center; font-weight:600; color:var(--primary-dark); border-bottom:2px solid #e2e8f0;">Acción</th>
                    </tr>
                </thead>
                <tbody>
    `;
    
    ventasFiltradas.forEach(venta => {
        const estado = venta.estado || 'Validando pago';
        const estadoColors = {
            'Validando pago': '#f59e0b',
            'En preparación': '#3b82f6',
            'En camino': '#8b5cf6',
            'Entregado': '#10b981'
        };
        const color = estadoColors[estado] || '#6b7280';
        const fecha = venta.fechaObj || parseFechaGoogleSheets(venta.fecha);
        const fechaFormateada = fecha ? fecha.toLocaleDateString('es-MX', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        }) : 'Fecha no disponible';
        
        html += `
            <tr style="border-bottom:1px solid #f3f4f6;">
                <td style="padding:0.8rem; font-weight:600; color:var(--primary-dark);">${escapeHtml(venta.idVenta)}</td>
                <td style="padding:0.8rem; color:var(--text-gray);">${fechaFormateada}</td>
                <td style="padding:0.8rem; text-align:center; color:var(--text-gray);">${venta.productos.length}</td>
                <td style="padding:0.8rem; text-align:right; font-weight:600; color:var(--primary-dark);">${formatoMexicano(venta.totalConIva || venta.total)}</td>
                <td style="padding:0.8rem; text-align:center;">
                    <span style="display:inline-block; padding:0.2rem 1rem; border-radius:50px; font-size:0.75rem; font-weight:600; color:white; background:${color};">
                        ${estado}
                    </span>
                </td>
                <td style="padding:0.8rem; text-align:center;">
                          <button onclick="verDetalleVenta('${escapeHtml(venta.idVenta)}')" style="padding:0.4rem 1rem; background:var(--primary-blue); color:white; border:none; border-radius:8px; cursor:pointer; font-size:0.8rem; transition:all 0.3s; font-family: 'Inter', sans-serif;">
                        <i class="fas fa-eye"></i> Ver
                    </button>
                </td>
            </tr>
        `;
    });
    
    html += `
                </tbody>
            </table>
        </div>
    `;
    
    container.innerHTML = html;
}

function renderizarEstadisticasProductos() {
    const container = document.getElementById('estadisticasContent');
    if (!container) return;
    
    if (productosMasComprados.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-chart-bar"></i>
                <h4>Sin datos de productos</h4>
                <p>No hay suficientes datos para mostrar estadísticas.</p>
            </div>
        `;
        return;
    }
    
    const topProductos = productosMasComprados.slice(0, 10);
    const maxImporte = topProductos.length > 0 ? topProductos[0].totalImporte : 1;
    
    let html = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.5rem; flex-wrap:wrap; gap:0.5rem;">
            <h3 style="margin:0; color:var(--primary-dark);">📊 Productos más comprados</h3>
            <span style="font-size:0.85rem; color:var(--text-gray);">Top ${topProductos.length} productos</span>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
    `;
    
    topProductos.forEach((prod, index) => {
        const porcentaje = (prod.totalImporte / maxImporte) * 100;
        
        html += `
            <div style="background:white; border-radius:12px; padding:1rem; border:1px solid #f3f4f6; box-shadow:0 2px 8px rgba(0,0,0,0.04);">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.3rem;">
                    <span style="font-weight:600; color:var(--primary-dark); font-size:0.95rem;">${prod.nombre}</span>
                    <span style="font-weight:700; color:var(--primary-dark); font-size:0.9rem;">${formatoMexicano(prod.totalImporte)}</span>
                </div>
                <div style="display:flex; justify-content:space-between; font-size:0.75rem; color:var(--text-gray); margin-bottom:0.3rem;">
                    <span>${prod.cantidad} unidades</span>
                    <span>${prod.veces} compras</span>
                </div>
                <div style="width:100%; height:6px; background:#f3f4f6; border-radius:3px; overflow:hidden;">
                    <div style="height:100%; border-radius:3px; background:linear-gradient(90deg, #3b82f6, #8b5cf6); width:${porcentaje}%; transition:width 1s ease;"></div>
                </div>
            </div>
        `;
    });
    
    html += `</div>`;
    
    const comprasPorMes = new Map();
    historialVentas.forEach(v => {
        const fecha = v.fechaObj || parseFechaGoogleSheets(v.fecha);
        if (!fecha) return;
        const key = `${fecha.getFullYear()}-${String(fecha.getMonth()+1).padStart(2,'0')}`;
        const label = `${fecha.toLocaleString('es-MX', {month:'short'})} ${fecha.getFullYear()}`;
        if (!comprasPorMes.has(key)) {
            comprasPorMes.set(key, { label, total: 0, cantidad: 0 });
        }
        const data = comprasPorMes.get(key);
        data.total += (v.totalConIva || v.total);
        data.cantidad += 1;
    });
    
    const mesesOrdenados = Array.from(comprasPorMes.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const ultimosMeses = mesesOrdenados.slice(-6);
    
    ultimosMeses.forEach(([key, data]) => {
        const promedio = data.cantidad > 0 ? data.total / data.cantidad : 0;
        html += `
            <div style="background:white; border-radius:12px; padding:1rem; border:1px solid #f3f4f6; text-align:center; box-shadow:0 2px 8px rgba(0,0,0,0.04);">
                <div style="font-weight:600; color:var(--primary-dark); font-size:1rem;">${data.label}</div>
                <div style="font-size:1.5rem; font-weight:700; color:var(--primary-dark);">${data.cantidad}</div>
                <div style="font-size:0.75rem; color:var(--text-gray);">compras</div>
                <div style="font-size:0.85rem; color:var(--primary-dark); font-weight:600; margin-top:0.3rem;">${formatoMexicano(data.total)}</div>
                <div style="font-size:0.7rem; color:var(--text-gray);">Promedio: ${formatoMexicano(promedio)}</div>
            </div>
        `;
    });
    
    html += `</div>`;
    container.innerHTML = html;
}

function verDetalleVenta(idVenta) {
    const venta = historialVentas.find(v => v.idVenta === idVenta);
    if (!venta) {
        mostrarNotificacion('❌ No se encontró la venta');
        return;
    }
    
    const fecha = venta.fechaObj || parseFechaGoogleSheets(venta.fecha);
    const fechaFormateada = fecha ? fecha.toLocaleDateString('es-MX', {
        day: '2-digit',
        month: 'long',
        year: 'numeric'
    }) : 'Fecha no disponible';
    
    const estadoColors = {
        'Validando pago': '#f59e0b',
        'En preparación': '#3b82f6',
        'En camino': '#8b5cf6',
        'Entregado': '#10b981'
    };
    const color = estadoColors[venta.estado] || '#6b7280';
    
    let htmlProductos = '';
        venta.productos.forEach(p => {
        htmlProductos += `
            <tr style="border-bottom:1px solid #f3f4f6;">
                <td style="padding:0.6rem; color:var(--text-gray);">${escapeHtml(p.nombre)}</td>
                <td style="padding:0.6rem; text-align:center; color:var(--text-gray);">${p.cantidad}</td>
                <td style="padding:0.6rem; text-align:right; color:var(--text-gray);">${formatoMexicano(p.importe)}</td>
            </tr>
        `;
    });
    
    const total = venta.totalConIva || venta.total;
    const subtotal = total / 1.16;
    const iva = total - subtotal;
    
    const modalHtml = `
        <div id="modalDetalleVenta" class="modal-overlay active" onclick="if(event.target===this) cerrarModalDetalleVenta()">
            <div class="modal" style="max-width:700px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.5rem;">
                     <h2 style="color:var(--primary-dark); margin:0;">🧾 ${escapeHtml(venta.idVenta)}</h2>
                    <button onclick="cerrarModalDetalleVenta()" style="background:none; border:none; font-size:1.5rem; cursor:pointer; color:var(--text-gray); transition:all 0.3s;">
                        <i class="fas fa-times"></i>
                    </button>
                </div>
                
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-bottom:1.5rem; background:var(--gray-light); padding:1rem; border-radius:12px;">
                    <div>
                        <div style="font-size:0.75rem; color:var(--text-gray);">Fecha</div>
                        <div style="font-weight:600; color:var(--primary-dark);">${fechaFormateada}</div>
                    </div>
                    <div>
                        <div style="font-size:0.75rem; color:var(--text-gray);">Estatus</div>
                        <div><span style="display:inline-block; padding:0.2rem 1rem; border-radius:50px; font-size:0.75rem; font-weight:600; color:white; background:${color};">${venta.estado}</span></div>
                    </div>
                    <div>
                        <div style="font-size:0.75rem; color:var(--text-gray);">Productos</div>
                        <div style="font-weight:600; color:var(--primary-dark);">${venta.productos.length}</div>
                    </div>
                    <div>
                        <div style="font-size:0.75rem; color:var(--text-gray);">Total</div>
                        <div style="font-weight:700; color:var(--primary-dark); font-size:1.1rem;">${formatoMexicano(total)}</div>
                    </div>
                </div>
                
                <h3 style="color:var(--primary-dark); margin-bottom:0.5rem;">📦 Productos</h3>
                <div style="overflow-x:auto; margin-bottom:1.5rem;">
                    <table style="width:100%; border-collapse:collapse; font-size:0.9rem;">
                        <thead>
                            <tr style="background:#f8f9fa;">
                                <th style="padding:0.6rem; text-align:left; font-weight:600; color:var(--primary-dark); border-bottom:2px solid #e2e8f0;">Producto</th>
                                <th style="padding:0.6rem; text-align:center; font-weight:600; color:var(--primary-dark); border-bottom:2px solid #e2e8f0;">Cantidad</th>
                                <th style="padding:0.6rem; text-align:right; font-weight:600; color:var(--primary-dark); border-bottom:2px solid #e2e8f0;">Importe</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${htmlProductos}
                        </tbody>
                    </table>
                </div>
                
                <div style="text-align:right; padding-top:1rem; border-top:2px solid #e2e8f0;">
                    <p style="margin:0.2rem 0;"><strong>Subtotal:</strong> ${formatoMexicano(subtotal)}</p>
                    <p style="margin:0.2rem 0;"><strong>IVA (16%):</strong> ${formatoMexicano(iva)}</p>
                    <p style="margin:0.2rem 0; font-size:1.2rem; font-weight:700; color:var(--primary-dark);"><strong>Total:</strong> ${formatoMexicano(total)}</p>
                </div>
                
                <div style="display:flex; gap:0.5rem; margin-top:1rem; flex-wrap:wrap;">
                    <button onclick="cerrarModalDetalleVenta()" class="btn-cerrar-modal" style="flex:1;">
                        <i class="fas fa-times"></i> Cerrar
                    </button>
                </div>
            </div>
        </div>
    `;
    
    const existing = document.getElementById('modalDetalleVenta');
    if (existing) existing.remove();
    
    document.body.insertAdjacentHTML('beforeend', modalHtml);
}

function cerrarModalDetalleVenta() {
    const modal = document.getElementById('modalDetalleVenta');
    if (modal) modal.remove();
}

function renderizarHistorialVacio() {
    const container = document.getElementById('historialContent');
    if (container) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-receipt"></i>
                <h4>Sin compras registradas</h4>
                <p>Aún no tienes compras en tu historial.</p>
            </div>
        `;
    }
    
    const ordenesContainer = document.getElementById('ordenesContent');
    if (ordenesContainer) {
        ordenesContainer.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-clock"></i>
                <h4>Sin órdenes recientes</h4>
                <p>No tienes compras en los últimos 15 días.</p>
            </div>
        `;
    }
    
    const estadisticasContainer = document.getElementById('estadisticasContent');
    if (estadisticasContainer) {
        estadisticasContainer.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-chart-bar"></i>
                <h4>Sin datos de productos</h4>
                <p>No hay suficientes datos para mostrar estadísticas.</p>
            </div>
        `;
    }
}

function filtrarHistorial() {
    const anoSelect = document.getElementById('filtroAno');
    const mesSelect = document.getElementById('filtroMes');
    const ano = anoSelect ? anoSelect.value : 'todos';
    const mes = mesSelect ? mesSelect.value : 'todos';
    renderizarHistorialCompras(ano, mes);
}

// ============================================
// CRÉDITOS PENDIENTES CON VALIDACIÓN (COLUMNA P)
// ============================================

function cargarCreditosPendientesConValidacion() {
    console.log('📋 Cargando créditos pendientes con validación (columna P)...');
    
    const container = document.getElementById('creditosPendientesContent');
    if (!container) return;
    
    const creditosFiltrados = historialVentas.filter(v => {
        const tipoPago = v.tipoPago || '';
        const saldoPendiente = v.saldoPendiente || v.total || 0;
        
        const esCredito = (tipoPago === 'Crédito' || tipoPago === 'Crédito Parcial');
        const tieneSaldo = saldoPendiente > 0.01;
        
        if (!esCredito || !tieneSaldo) return false;
        
        const estaValidado = v.validado === true;
        
        return !estaValidado;
    });
    
    creditosPendientes = creditosFiltrados;
    
    const creditosEnProceso = creditosPendientes.filter(v => (v.estatusPago || '') === 'SI');
    const creditosPendientesReales = creditosPendientes.filter(v => (v.estatusPago || '') !== 'SI');
    
    if (creditosPendientes.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-check-circle" style="color:#16a34a;"></i>
                <h4>Sin créditos pendientes</h4>
                <p>No tienes compras a crédito pendientes de liquidar.</p>
            </div>
        `;
        document.getElementById('totalCreditoPendiente').textContent = 'Total: $0.00';
        return;
    }
    
    let totalPendiente = 0;
    let html = `<div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">`;
    
    creditosEnProceso.forEach((venta, index) => {
        const saldoPendiente = venta.saldoPendiente || venta.total || 0;
        totalPendiente += saldoPendiente;
        
        const fecha = venta.fechaObj || parseFechaGoogleSheets(venta.fecha);
        const fechaFormateada = fecha ? fecha.toLocaleDateString('es-MX', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        }) : 'Fecha no disponible';
        
        let fechaPago = null;
        let fechaPagoFormateada = 'No definida';
        
        if (venta.fechaPago) {
            fechaPago = new Date(venta.fechaPago);
            if (!isNaN(fechaPago.getTime())) {
                fechaPagoFormateada = fechaPago.toLocaleDateString('es-MX', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric'
                });
            }
        }
        
        if (!fechaPago || isNaN(fechaPago.getTime())) {
            const fechaVenta = venta.fechaObj || parseFechaGoogleSheets(venta.fecha);
            const diasCredito = venta.diasCredito || 28;
            if (fechaVenta) {
                fechaPago = new Date(fechaVenta);
                fechaPago.setDate(fechaPago.getDate() + diasCredito);
                if (!isNaN(fechaPago.getTime())) {
                    fechaPagoFormateada = fechaPago.toLocaleDateString('es-MX', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric'
                    });
                }
            }
        }
        
        html += `
            <div style="background:white; border-radius:12px; padding:1.2rem; border:1px solid #bfdbfe; box-shadow:0 2px 8px rgba(0,0,0,0.04);">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:0.5rem;">
                    <div>
                        <span style="font-weight:700; color:var(--primary-dark); font-size:1rem;">${venta.idVenta}</span>
                        <span style="font-size:0.75rem; color:var(--text-gray); margin-left:0.5rem;">${fechaFormateada}</span>
                        <div style="font-size:0.8rem; color:var(--text-gray); margin-top:0.2rem;">
                            <span class="badge badge-warning">${venta.tipoPago || 'Crédito'}</span>
                            <span class="badge badge-info" style="margin-left:0.5rem;background:#3b82f6;color:white;">Validando pago</span>
                            ${venta.diasCredito ? `<span style="font-size:0.7rem; color:var(--text-gray); margin-left:0.5rem;">${venta.diasCredito} días</span>` : ''}
                        </div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-weight:700; color:#3b82f6; font-size:1.1rem;">
                            ${formatoMexicano(saldoPendiente)}
                        </div>
                        <div style="font-size:0.7rem; color:var(--text-gray);">Límite: ${fechaPagoFormateada}</div>
                        <div style="font-size:0.7rem; color:#3b82f6; font-weight:600;">Validando pago</div>
                    </div>
                </div>
                <div style="margin-top:0.5rem; padding-top:0.5rem; border-top:1px solid #f3f4f6;">
                    <div style="font-size:0.8rem; color:var(--text-gray);">
                        <strong>Productos:</strong> ${venta.productos ? venta.productos.length : 0}
                    </div>
                    <div style="font-size:0.8rem; color:var(--text-gray);">
                        <strong>Total:</strong> ${formatoMexicano(venta.total || 0)}
                        ${venta.anticipo ? ` | <strong>Pagado:</strong> ${formatoMexicano(venta.anticipo)}` : ''}
                    </div>
                </div>
                <div style="width:100%; margin-top:0.8rem; padding:0.5rem; text-align:center; background:#eff6ff; border-radius:8px; color:#3b82f6; font-weight:600; font-size:0.85rem;">
                    <i class="fas fa-spinner fa-spin"></i> Validando pago...
                </div>
            </div>
        `;
    });
    
    creditosPendientesReales.forEach((venta, index) => {
        const saldoPendiente = venta.saldoPendiente || venta.total || 0;
        totalPendiente += saldoPendiente;
        
        const fecha = venta.fechaObj || parseFechaGoogleSheets(venta.fecha);
        const fechaFormateada = fecha ? fecha.toLocaleDateString('es-MX', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        }) : 'Fecha no disponible';
        
        let fechaPago = null;
        let fechaPagoFormateada = 'No definida';
        
        if (venta.fechaPago) {
            fechaPago = new Date(venta.fechaPago);
            if (!isNaN(fechaPago.getTime())) {
                fechaPagoFormateada = fechaPago.toLocaleDateString('es-MX', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric'
                });
            }
        }
        
        if (!fechaPago || isNaN(fechaPago.getTime())) {
            const fechaVenta = venta.fechaObj || parseFechaGoogleSheets(venta.fecha);
            const diasCredito = venta.diasCredito || 28;
            if (fechaVenta) {
                fechaPago = new Date(fechaVenta);
                fechaPago.setDate(fechaPago.getDate() + diasCredito);
                if (!isNaN(fechaPago.getTime())) {
                    fechaPagoFormateada = fechaPago.toLocaleDateString('es-MX', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric'
                    });
                }
            }
        }
        
        const estaVencido = fechaPago && !isNaN(fechaPago.getTime()) && fechaPago < new Date();
        const estadoColor = estaVencido ? '#dc2626' : '#92400e';
        const estadoTexto = estaVencido ? '⚠️ VENCIDO' : 'Pendiente';
        
        html += `
            <div style="background:white; border-radius:12px; padding:1.2rem; border:1px solid ${estaVencido ? '#fecaca' : '#fef3c7'}; box-shadow:0 2px 8px rgba(0,0,0,0.04);">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:0.5rem;">
                    <div>
                        <span style="font-weight:700; color:var(--primary-dark); font-size:1rem;">${venta.idVenta}</span>
                        <span style="font-size:0.75rem; color:var(--text-gray); margin-left:0.5rem;">${fechaFormateada}</span>
                        <div style="font-size:0.8rem; color:var(--text-gray); margin-top:0.2rem;">
                            <span class="badge badge-warning">${venta.tipoPago || 'Crédito'}</span>
                            ${estaVencido ? '<span class="badge badge-danger" style="margin-left:0.5rem;">VENCIDO</span>' : ''}
                            ${venta.diasCredito ? `<span style="font-size:0.7rem; color:var(--text-gray); margin-left:0.5rem;">${venta.diasCredito} días</span>` : ''}
                        </div>
                    </div>
                    <div style="text-align:right;">
                        <div style="font-weight:700; color:${estadoColor}; font-size:1.1rem;">
                            ${formatoMexicano(saldoPendiente)}
                        </div>
                        <div style="font-size:0.7rem; color:var(--text-gray);">Límite: ${fechaPagoFormateada}</div>
                        <div style="font-size:0.7rem; color:${estadoColor}; font-weight:600;">${estadoTexto}</div>
                    </div>
                </div>
                <div style="margin-top:0.5rem; padding-top:0.5rem; border-top:1px solid #f3f4f6;">
                    <div style="font-size:0.8rem; color:var(--text-gray);">
                        <strong>Productos:</strong> ${venta.productos ? venta.productos.length : 0}
                    </div>
                    <div style="font-size:0.8rem; color:var(--text-gray);">
                        <strong>Total:</strong> ${formatoMexicano(venta.total || 0)}
                        ${venta.anticipo ? ` | <strong>Pagado:</strong> ${formatoMexicano(venta.anticipo)}` : ''}
                    </div>
                </div>
                <button class="btn-primary" style="width:100%; margin-top:0.8rem; padding:0.5rem; font-size:0.85rem;" 
                        onclick="abrirModalPagoCreditoPendiente('${venta.idVenta}')">
                    <i class="fas fa-university"></i> Liquidar con Transferencia
                </button>
            </div>
        `;
    });
    
    html += `</div>`;
    container.innerHTML = html;
    document.getElementById('totalCreditoPendiente').textContent = `Total: ${formatoMexicano(totalPendiente)}`;
}

function abrirModalPagoCreditoPendiente(idVenta) {
    const venta = creditosPendientes.find(v => v.idVenta === idVenta);
    if (!venta) {
        mostrarNotificacion('❌ No se encontró la venta');
        return;
    }
    
    creditoSeleccionadoParaPago = venta;
    const saldoPendiente = venta.saldoPendiente || venta.total || 0;
    
    const modalHtml = `
        <div id="modalPagoCredito" class="modal-overlay active" onclick="if(event.target===this) cerrarModalPagoCredito()">
            <div class="modal" style="max-width:500px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
                    <h2 style="color:var(--primary-dark); margin:0;">💳 Liquidar Crédito</h2>
                    <button onclick="cerrarModalPagoCredito()" style="background:none; border:none; font-size:1.5rem; cursor:pointer; color:var(--text-gray);">
                        <i class="fas fa-times"></i>
                    </button>
                </div>
                
                <div id="modalPagoCreditoMensaje" style="display:none;"></div>
                
                <div style="background:#fef3c7; padding:1rem; border-radius:12px; margin-bottom:1rem; border:1px solid #fde68a;">
                    <p style="margin:0; font-weight:600; color:#92400e;">🧾 ${venta.idVenta}</p>
                    <p style="margin:0.3rem 0 0 0; font-size:0.9rem; color:#92400e;">
                        <strong>Saldo pendiente:</strong> ${formatoMexicano(saldoPendiente)}
                    </p>
                </div>
                
                <div class="datos-bancarios">
                    <p><strong>PROCONSTRUCCIONMX SAS DE CV</strong></p>
                    <p><strong>BANCO:</strong> BBVA</p>
                    <p><strong>NÚMERO DE CUENTA:</strong> 0127744064</p>
                    <p><strong>CUENTA CLABE:</strong> 012180001277440643</p>
                </div>
                
                <div class="form-group">
                    <label>Monto a transferir: <strong id="montoTransferenciaCredito">${formatoMexicano(saldoPendiente)}</strong></label>
                </div>
                <div class="form-group">
                    <label>Número de referencia o folio de transferencia <span style="color:red;">*</span></label>
                    <input type="text" id="referenciaTransferenciaCredito" placeholder="Ej: 1234567890">
                </div>
                <div class="form-group">
                    <label>Subir comprobante de transferencia <span style="color:red;">*</span></label>
                    <div class="file-upload" onclick="document.getElementById('comprobanteFileCredito').click()">
                        <i class="fas fa-cloud-upload-alt" style="font-size:2rem; color: var(--accent-orange);"></i>
                        <p>Haz clic para seleccionar tu comprobante</p>
                        <p class="file-name" id="fileNameCredito">Ningún archivo seleccionado</p>
                        <input type="file" id="comprobanteFileCredito" accept="image/*,application/pdf" onchange="cargarComprobanteCredito(event)">
                    </div>
                </div>
                
                <button class="btn-enviar" id="btnConfirmarPagoCredito" onclick="procesarPagoCreditoPendiente()" disabled>
                    <i class="fas fa-paper-plane"></i> Confirmar Pago
                </button>
                <button class="btn-cerrar-modal" onclick="cerrarModalPagoCredito()">
                    <i class="fas fa-times"></i> Cancelar
                </button>
            </div>
        </div>
    `;
    
    const existing = document.getElementById('modalPagoCredito');
    if (existing) existing.remove();
    
    document.body.insertAdjacentHTML('beforeend', modalHtml);
    
    document.getElementById('referenciaTransferenciaCredito').addEventListener('input', validarCamposCreditoPendiente);
}

function validarCamposCreditoPendiente() {
    const referencia = document.getElementById('referenciaTransferenciaCredito').value.trim();
    const archivo = document.getElementById('fileNameCredito').textContent;
    const btn = document.getElementById('btnConfirmarPagoCredito');
    
    if (btn) {
        if (referencia && archivo && archivo !== 'Ningún archivo seleccionado') {
            btn.disabled = false;
            btn.title = '';
            btn.style.opacity = '1';
            btn.style.cursor = 'pointer';
        } else {
            btn.disabled = true;
            btn.title = 'Completa el número de referencia y sube el comprobante';
            btn.style.opacity = '0.5';
            btn.style.cursor = 'not-allowed';
        }
    }
}

function cerrarModalPagoCredito() {
    const modal = document.getElementById('modalPagoCredito');
    if (modal) modal.remove();
    comprobanteCreditoBase64 = null;
    comprobanteCreditoNombre = null;
    creditoSeleccionadoParaPago = null;
}

function mostrarMensajeModalPagoCredito(tipo, mensaje) {
    const div = document.getElementById('modalPagoCreditoMensaje');
    if (div) {
        div.className = tipo === 'exito' ? 'mensaje-exito' : 'mensaje-error';
        div.innerHTML = mensaje;
        div.style.display = 'block';
    }
}

async function procesarPagoCreditoPendiente() {
    const referencia = document.getElementById('referenciaTransferenciaCredito').value.trim();
    
    if (!referencia) {
        mostrarMensajeModalPagoCredito('error', '⚠️ El número de referencia o folio de transferencia es obligatorio.');
        return;
    }
    
    if (!comprobanteCreditoBase64) {
        mostrarMensajeModalPagoCredito('error', '⚠️ Por favor, sube el comprobante de transferencia.');
        return;
    }
    
    if (!creditoSeleccionadoParaPago) {
        mostrarMensajeModalPagoCredito('error', '❌ No se encontró la venta seleccionada.');
        return;
    }
    
    const btn = document.getElementById('btnConfirmarPagoCredito');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="loading-spinner"></span> Procesando...';
        btn.style.opacity = '0.5';
        btn.style.cursor = 'not-allowed';
    }
    
    try {
        const venta = creditoSeleccionadoParaPago;
        const saldoPendiente = venta.saldoPendiente || venta.total || 0;
        
        const folioOriginal = venta.idVenta;
        const fecha = new Date();
        
        const productosParaVenta = venta.productos ? venta.productos.map(p => ({
            ...p,
            _tipo: 'pago'
        })) : [];
        
        const datosVenta = {
            folio: folioOriginal,
            fecha: fecha,
            cliente: clienteData,
            direccion: null,
            productos: productosParaVenta,
            total: saldoPendiente,
            subtotal: saldoPendiente / 1.16,
            iva: saldoPendiente - (saldoPendiente / 1.16),
            tipoPago: 'Transferencia (Liquidación Crédito)',
            referencia: referencia,
            comprobante: comprobanteCreditoBase64,
            comprobanteNombre: comprobanteCreditoNombre,
            comprobanteTipo: 'image/jpeg',
            sucursal: SUCURSAL_WEB,
            nombreDireccion: 'Liquidación de crédito',
            requiereFactura: false,
            datosFactura: null,
            montoPago: saldoPendiente,
            montoCredito: 0,
            estadoPago: 'Liquidado',
            esCreditoParcial: false,
            diasCredito: 0,
            fechaPago: null,
            saldoPendiente: 0,
            anticipo: saldoPendiente,
            esLiquidacionCredito: true,
            idVentaOriginal: venta.idVenta,
            creditoOriginal: saldoPendiente
        };
        
        console.log('📊 Liquidando crédito:', datosVenta);
        
        await guardarVentaEnEstadisticas(datosVenta);
        await enviarCorreoConAdjuntoAppsScript(datosVenta);
        
        try {
            await fetchAutenticado(`${WORKER_URL}/ventas`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'text/plain;charset=utf-8',
                },
                body: JSON.stringify({
                    action: 'actualizarEstatusPago',
                    idVentaOriginal: venta.idVenta
                })
            });
            console.log('✅ Estatus actualizado a SI para:', venta.idVenta);
        } catch (error) {
            console.error('❌ Error al actualizar estatus:', error);
        }
        
        mostrarMensajeModalPagoCredito('exito', `
            ✅ ¡Pago registrado con éxito!<br>
            <strong>Venta original:</strong> ${venta.idVenta}<br>
            <strong>Monto liquidado:</strong> ${formatoMexicano(saldoPendiente)}<br>
            <strong>Referencia:</strong> ${referencia}<br><br>
            Se ha enviado un correo a ventas@proconstruccionmx.com con los detalles.
            <br><br>
            <span style="color:#16a34a;font-weight:600;">✅ El estatus de la venta ha sido actualizado a "Validando pago".</span>
        `);
        
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '✅ Pago registrado';
            btn.style.opacity = '1';
            btn.style.cursor = 'default';
        }
        
        setTimeout(() => {
            cerrarModalPagoCredito();
            cargarHistorialCompras();
        }, 5000);
        
    } catch (error) {
        console.error('Error al procesar pago:', error);
        mostrarMensajeModalPagoCredito('error', '❌ Error al procesar el pago. Por favor, intenta de nuevo.');
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-paper-plane"></i> Confirmar Pago';
            btn.style.opacity = '1';
            btn.style.cursor = 'pointer';
        }
    }
}

// ============================================
// FUNCIONES AUXILIARES
// ============================================

function formatoMexicano(numero) {
    const num = Number(numero);
    if (isNaN(num)) return '$0.00';
    const partes = num.toFixed(2).split('.');
    const enteros = partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `$${enteros}.${partes[1]}`;
}

function mostrarNotificacion(mensaje) {
    const div = document.createElement('div');
    div.style.cssText = `
        position: fixed;
        bottom: 30px;
        left: 50%;
        transform: translateX(-50%);
        background: #0A2540;
        color: white;
        padding: 1rem 2rem;
        border-radius: 12px;
        font-weight: 600;
        z-index: 2000;
        box-shadow: 0 8px 30px rgba(0,0,0,0.2);
        animation: fadeInUp 0.3s ease-out;
        max-width: 90%;
        text-align: center;
    `;
    div.textContent = mensaje;
    document.body.appendChild(div);
    
    setTimeout(() => {
        div.style.opacity = '0';
        div.style.transition = 'opacity 0.3s ease';
        setTimeout(() => div.remove(), 300);
    }, 3000);
}

function mostrarMensajeModal(tipo, mensaje) {
    const div = document.getElementById('modalMensaje');
    div.className = tipo === 'exito' ? 'mensaje-exito' : 'mensaje-error';
    div.innerHTML = mensaje;
    div.style.display = 'block';
}

function configurarTabs() {
    const tabs = document.querySelectorAll('.dashboard-tabs button');
    const contents = document.querySelectorAll('.tab-content');
    
    tabs.forEach(tab => {
        tab.addEventListener('click', function() {
            const target = this.dataset.tab;
            
            tabs.forEach(t => t.classList.remove('active'));
            this.classList.add('active');
            
            contents.forEach(c => c.classList.remove('active'));
            document.getElementById(target).classList.add('active');
            
            if (target === 'tab-compras' && historialVentas.length === 0) {
                cargarHistorialCompras();
            }
            
            if (target === 'tab-sesiones') {
                cargarSesionesActivas();
            }
        });
    });
    
    // ⭐ NUEVO: Si la URL trae ?tab=sesiones, activar esa pestaña automáticamente
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'sesiones') {
        const tabSesiones = document.querySelector('[data-tab="tab-sesiones"]');
        if (tabSesiones) {
            setTimeout(() => tabSesiones.click(), 500);
        }
    }
}
// ============================================
// ⭐ FASE 2: PANEL DE SESIONES
// ============================================

let sesionesActivas = [];

async function cargarSesionesActivas() {
    const container = document.getElementById('sesionesContent');
    if (!container) return;
    
    container.innerHTML = `
        <div class="sesiones-loading">
            <i class="fas fa-spinner fa-spin"></i>
            <p>Cargando sesiones...</p>
        </div>
    `;
    
    try {
        console.log('📥 Cargando sesiones activas...');
        
        const response = await fetchAutenticado(`${WORKER_URL}/sesiones`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify({ action: 'listar' })
        });
        
        const result = await response.json();
        console.log('📥 Respuesta /sesiones:', result);
        
        if (!result.success || !result.sesiones) {
            container.innerHTML = `
                <div class="empty-state">
                    <i class="fas fa-exclamation-triangle" style="color:#dc2626;"></i>
                    <h4>Error al cargar sesiones</h4>
                    <p>${result.error || 'No se pudieron obtener las sesiones activas.'}</p>
                    <button class="btn-primary" style="margin-top:1rem;padding:0.6rem 1.5rem;" onclick="cargarSesionesActivas()">
                        <i class="fas fa-sync-alt"></i> Reintentar
                    </button>
                </div>
            `;
            return;
        }
        
        sesionesActivas = result.sesiones;
        console.log(`📦 Sesiones activas: ${sesionesActivas.length}`);
        
        renderizarSesiones(sesionesActivas);
        
    } catch (error) {
        console.error('❌ Error al cargar sesiones:', error);
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-exclamation-triangle" style="color:#dc2626;"></i>
                <h4>Error de conexión</h4>
                <p>No se pudo conectar con el servidor. Intenta de nuevo.</p>
                <button class="btn-primary" style="margin-top:1rem;padding:0.6rem 1.5rem;" onclick="cargarSesionesActivas()">
                    <i class="fas fa-sync-alt"></i> Reintentar
                </button>
            </div>
        `;
    }
}

function renderizarSesiones(sesiones) {
    const container = document.getElementById('sesionesContent');
    if (!container) return;
    
    if (!sesiones || sesiones.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-shield-alt" style="color:#16a34a;"></i>
                <h4>Sin sesiones activas</h4>
                <p>No hay dispositivos con sesión activa en este momento.</p>
            </div>
        `;
        return;
    }
    
    const tokenActual = sessionStorage.getItem('sessionToken');
    
    let html = `<div class="sesiones-grid">`;
    
    sesiones.forEach((sesion, index) => {
        const esActual = sesion.token === tokenActual;
        const infoDispositivo = parseUserAgent(sesion.userAgent);
        const icono = obtenerIconoDispositivo(infoDispositivo.tipo);
        const tokenCorto = sesion.token ? sesion.token.substring(0, 8) + '...' : 'N/A';
        const ubicacion = sesion.ubicacion || 'Desconocida';
        const ip = sesion.ip || 'Desconocida';
        const fechaCreacion = formatearFechaSesion(sesion.fechaCreacion);
        const fechaExpiracion = formatearFechaSesion(sesion.fechaExpiracion);
        
        html += `
            <div class="sesion-card ${esActual ? 'actual' : ''}" id="sesion-card-${index}">
                <div class="sesion-header">
                    <div class="sesion-header-left">
                        <div class="sesion-icon">
                            <i class="fas ${icono}"></i>
                        </div>
                          <div class="sesion-titulo">
                            <h4>${escapeHtml(infoDispositivo.navegador)} en ${escapeHtml(infoDispositivo.so)}</h4>
                            <small>${escapeHtml(infoDispositivo.descripcion)}</small>
                        </div>
                    </div>
                </div>
                <div class="sesion-body">
                                        <div class="sesion-info-row">
                        <i class="fas fa-globe"></i>
                        <span><strong>Ubicación:</strong> ${escapeHtml(ubicacion)}</span>
                    </div>
                    <div class="sesion-info-row">
                        <i class="fas fa-network-wired"></i>
                        <span><strong>IP:</strong> ${escapeHtml(ip)}</span>
                    </div>
                    <div class="sesion-info-row">
                        <i class="fas fa-key"></i>
                        <span><strong>Token:</strong> ${escapeHtml(tokenCorto)}</span>
                    </div>
                </div>
                <div class="sesion-footer">
                    <div class="sesion-fechas">
                        <div><i class="fas fa-sign-in-alt"></i> Inicio: ${fechaCreacion}</div>
                        <div><i class="fas fa-hourglass-half"></i> Expira: ${fechaExpiracion}</div>
                    </div>
                    ${esActual ? `
                        <span style="font-size:0.7rem;color:var(--accent-orange-dark);font-weight:700;">
                            <i class="fas fa-check-circle"></i> Actual
                        </span>
                    ` : `
                        <button class="btn-cerrar-sesion" onclick="cerrarSesionDispositivo('${sesion.token}', ${esActual}, ${index})">
                            <i class="fas fa-sign-out-alt"></i> Cerrar
                        </button>
                    `}
                </div>
            </div>
        `;
    });
    
    html += `</div>`;
    container.innerHTML = html;
}

function parseUserAgent(ua) {
    if (!ua || ua === 'Desconocido' || ua === 'Desconocida') {
        return {
            navegador: 'Desconocido',
            so: 'Desconocido',
            tipo: 'desconocido',
            descripcion: 'Dispositivo no identificado'
        };
    }
    
    let navegador = 'Desconocido';
    let so = 'Desconocido';
    let tipo = 'desktop';
    let descripcion = '';
    
    // Detectar navegador
    if (ua.includes('Edg/') || ua.includes('Edge/')) {
        navegador = 'Edge';
    } else if (ua.includes('OPR/') || ua.includes('Opera')) {
        navegador = 'Opera';
    } else if (ua.includes('Chrome/') && !ua.includes('Chromium')) {
        navegador = 'Chrome';
    } else if (ua.includes('Firefox/')) {
        navegador = 'Firefox';
    } else if (ua.includes('Safari/') && !ua.includes('Chrome')) {
        navegador = 'Safari';
    }
    
    // Detectar SO
    if (ua.includes('iPhone')) {
        so = 'iPhone';
        tipo = 'movil';
    } else if (ua.includes('iPad')) {
        so = 'iPad';
        tipo = 'tablet';
    } else if (ua.includes('Android')) {
        so = 'Android';
        tipo = ua.includes('Mobile') ? 'movil' : 'tablet';
    } else if (ua.includes('Windows NT 10.0')) {
        so = 'Windows 10/11';
    } else if (ua.includes('Windows NT 6.3')) {
        so = 'Windows 8.1';
    } else if (ua.includes('Windows NT 6.1')) {
        so = 'Windows 7';
    } else if (ua.includes('Windows')) {
        so = 'Windows';
    } else if (ua.includes('Macintosh') || ua.includes('Mac OS X')) {
        so = 'macOS';
    } else if (ua.includes('Linux')) {
        so = 'Linux';
    }
    
    // Versión del navegador
    let version = '';
    const matchChrome = ua.match(/Chrome\/(\d+)/);
    const matchFirefox = ua.match(/Firefox\/(\d+)/);
    const matchSafari = ua.match(/Version\/(\d+)/);
    const matchEdge = ua.match(/Edg\/(\d+)/);
    
    if (navegador === 'Chrome' && matchChrome) version = matchChrome[1];
    else if (navegador === 'Firefox' && matchFirefox) version = matchFirefox[1];
    else if (navegador === 'Safari' && matchSafari) version = matchSafari[1];
    else if (navegador === 'Edge' && matchEdge) version = matchEdge[1];
    
    descripcion = `${navegador} ${version ? 'v' + version : ''} · ${so}`.trim();
    
    return { navegador, so, tipo, descripcion };
}

function obtenerIconoDispositivo(tipo) {
    switch (tipo) {
        case 'movil': return 'fa-mobile-alt';
        case 'tablet': return 'fa-tablet-alt';
        case 'desktop': return 'fa-laptop';
        default: return 'fa-question-circle';
    }
}

function formatearFechaSesion(fechaStr) {
    if (!fechaStr) return 'N/A';
    
    // El Apps Script devuelve String(data[i][2]) que suele ser "Wed Oct 22 2026 21:47:06 GMT-0600..."
    // o también "22/10/2026 21:47:06" si se formateó distinto.
    try {
        const fecha = new Date(fechaStr);
        if (!isNaN(fecha.getTime())) {
            return fecha.toLocaleString('es-MX', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });
        }
    } catch (e) {}
    
    // Fallback: intentar parsear como "22/10/2026 21:47:06"
    const match = String(fechaStr).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})/);
    if (match) {
        const fecha = new Date(
            parseInt(match[3]),
            parseInt(match[2]) - 1,
            parseInt(match[1]),
            parseInt(match[4]),
            parseInt(match[5]),
            parseInt(match[6])
        );
        if (!isNaN(fecha.getTime())) {
            return fecha.toLocaleString('es-MX', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });
        }
    }
    
    return String(fechaStr);
}

async function cerrarSesionDispositivo(tokenSesion, esActual, index) {
    if (esActual) {
        if (!confirm('⚠️ Estás a punto de cerrar TU PROPIA sesión. Serás redirigido al login. ¿Continuar?')) {
            return;
        }
    } else {
        if (!confirm('¿Cerrar la sesión de este dispositivo? El usuario tendrá que volver a iniciar sesión en él.')) {
            return;
        }
    }
    
    const card = document.getElementById(`sesion-card-${index}`);
    const boton = card ? card.querySelector('.btn-cerrar-sesion') : null;
    if (boton) {
        boton.disabled = true;
        boton.innerHTML = '<span class="loading-spinner" style="width:14px;height:14px;border-width:2px;"></span> Cerrando...';
    }
    
    try {
        console.log('🔒 Cerrando sesión:', tokenSesion.substring(0, 10) + '...');
        
        const response = await fetchAutenticado(`${WORKER_URL}/sesiones`, {
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
            },
            body: JSON.stringify({
                action: 'cerrar',
                tokenCerrar: tokenSesion
            })
        });
        
        const result = await response.json();
        console.log('📥 Respuesta cerrar sesión:', result);
        
        if (result.success) {
            mostrarNotificacion('✅ Sesión cerrada correctamente');
            
            if (esActual) {
                setTimeout(() => {
                    sessionStorage.clear();
                    window.location.href = 'login.html';
                }, 1000);
            } else {
                if (card) {
                    card.style.transition = 'all 0.4s ease';
                    card.style.opacity = '0';
                    card.style.transform = 'scale(0.9)';
                    setTimeout(() => {
                        card.remove();
                        sesionesActivas = sesionesActivas.filter(s => s.token !== tokenSesion);
                        if (sesionesActivas.length === 0) {
                            renderizarSesiones([]);
                        }
                    }, 400);
                }
            }
        } else {
            mostrarNotificacion('❌ ' + (result.error || 'No se pudo cerrar la sesión'));
            if (boton) {
                boton.disabled = false;
                boton.innerHTML = '<i class="fas fa-sign-out-alt"></i> Cerrar';
            }
        }
        
    } catch (error) {
        console.error('❌ Error al cerrar sesión:', error);
        mostrarNotificacion('❌ Error al cerrar la sesión. Intenta de nuevo.');
        if (boton) {
            boton.disabled = false;
            boton.innerHTML = '<i class="fas fa-sign-out-alt"></i> Cerrar';
        }
    }
}
// ============================================
// SPLASH SCREEN (Bloque 1)
// ============================================
const SPLASH_TEXTS = [
    'Cargando tus datos...',
    'Preparando tu catálogo...',
    'Verificando tus precios especiales...',
    'Revisando tus direcciones...',
    'Casi listo...'
];

let splashTextIndex = 0;
let splashInterval = null;
let splashStartTime = 0;
const SPLASH_MIN_DURATION = 1500; // mínimo 1.5s para que no parpadee

function iniciarSplashScreen() {
    splashStartTime = Date.now();
    splashTextIndex = 0;
    
    const splashText = document.getElementById('splashText');
    if (splashText) splashText.textContent = SPLASH_TEXTS[0];
    
    splashInterval = setInterval(() => {
        splashTextIndex = (splashTextIndex + 1) % SPLASH_TEXTS.length;
        const el = document.getElementById('splashText');
        if (el) {
            el.style.opacity = '0';
            setTimeout(() => {
                el.textContent = SPLASH_TEXTS[splashTextIndex];
                el.style.opacity = '1';
            }, 200);
        }
    }, 2000);
}

function actualizarTexto() {
    // Avanza el texto manualmente cuando termina una carga
    splashTextIndex = (splashTextIndex + 1) % SPLASH_TEXTS.length;
    const el = document.getElementById('splashText');
    if (el) {
        el.style.opacity = '0';
        setTimeout(() => {
            el.textContent = SPLASH_TEXTS[splashTextIndex];
            el.style.opacity = '1';
        }, 200);
    }
}

function finalizarSplashScreen() {
    const elapsed = Date.now() - splashStartTime;
    const remaining = Math.max(0, SPLASH_MIN_DURATION - elapsed);
    
    setTimeout(() => {
        if (splashInterval) {
            clearInterval(splashInterval);
            splashInterval = null;
        }
        
        const splash = document.getElementById('splashScreen');
        if (splash) {
            const el = document.getElementById('splashText');
            if (el) el.textContent = '¡Todo listo!';
            
            setTimeout(() => {
                splash.classList.add('hidden');
            }, 400);
        }
    }, remaining);
}

function mostrarErrorSplash(mensaje) {
    if (splashInterval) {
        clearInterval(splashInterval);
        splashInterval = null;
    }
    
    const errorDiv = document.getElementById('splashError');
    const errorText = document.getElementById('splashErrorText');
    const spinner = document.querySelector('.splash-spinner');
    const text = document.getElementById('splashText');
    const subtext = document.getElementById('splashSubtext');
    
    if (spinner) spinner.style.display = 'none';
    if (text) text.textContent = 'Algo salió mal';
    if (subtext) subtext.style.display = 'none';
    if (errorText) errorText.textContent = mensaje;
    if (errorDiv) errorDiv.style.display = 'block';
}
// ============================================
// ⭐ ETAPA 2: DIRECCIÓN OBLIGATORIA ANTES DE BUSCAR
// ============================================

let categoriaActiva = null;

function inicializarPasoDireccion() {
    const select = document.getElementById('selectDireccionInicial');
    if (!select) {
        console.warn('⚠️ selectDireccionInicial no existe en el DOM todavía');
        return;
    }
    
    // Verificar que direccionesCliente sea un array con datos
    if (!Array.isArray(direccionesCliente) || direccionesCliente.length === 0) {
        console.warn('⚠️ direccionesCliente vacío, no se puede poblar el selector');
        select.innerHTML = '<option value="">-- No tienes direcciones guardadas --</option>';
        return;
    }
    
    console.log('📍 Poblando selector de direcciones con', direccionesCliente.length, 'direcciones');
    
    select.innerHTML = '<option value="">-- Selecciona una dirección --</option>';
    direccionesCliente.forEach((dir, index) => {
        const option = document.createElement('option');
        option.value = index;
        const nombre = dir.nombre || 'Sin nombre';
        const calle = dir.calle || '';
        const colonia = dir.colonia || '';
        const alcaldia = dir.alcaldia || '';
        const estado = dir.estado || '';
        option.textContent = dir.nombre || `Dirección ${index + 1}`;
        select.appendChild(option);
    });
    
    // Si ya había una dirección seleccionada, restaurarla
    if (window.direccionInicialSeleccionada) {
        const idx = direccionesCliente.findIndex(d => 
            d.nombre === window.direccionInicialSeleccionada.nombre &&
            d.calle === window.direccionInicialSeleccionada.calle
        );
        if (idx >= 0) {
            select.value = idx;
            habilitarContinuarDireccion();
        }
    }
}

function habilitarContinuarDireccion() {
    const select = document.getElementById('selectDireccionInicial');
    const btn = document.getElementById('btnContinuarDireccion');
    if (!select || !btn) return;
    
    if (select.value !== '') {
        btn.disabled = false;
        btn.style.opacity = '1';
        btn.style.cursor = 'pointer';
        btn.style.background = 'var(--accent-orange)';
    } else {
        btn.disabled = true;
        btn.style.opacity = '0.5';
        btn.style.cursor = 'not-allowed';
        btn.style.background = 'var(--accent-orange)';
    }
}

function continuarConBusqueda() {
    const select = document.getElementById('selectDireccionInicial');
    const index = parseInt(select.value);
    
    if (isNaN(index) || index < 0 || index >= direccionesCliente.length) {
        mostrarNotificacion('⚠️ Selecciona una dirección para continuar.');
        return;
    }
    
    const dir = direccionesCliente[index];
    window.direccionInicialSeleccionada = {
        alcaldia: dir.alcaldia || '',
        nombre: dir.nombre || 'Sin nombre',
        calle: dir.calle || '',
        colonia: dir.colonia || '',
        estado: dir.estado || '',
        cp: dir.cp || '',
        mapsUrl: dir.mapsUrl || '',
        telefono: dir.telefono || '',
        nombreRecibe: dir.nombreRecibe || ''
    };
    
        // ⭐ ETAPA 2: Calcular localidad del cliente y proveedores elegibles
    window.localidadCliente = determinarLocalidadCliente(dir);
    window.proveedoresElegibles = calcularProveedoresElegibles(window.localidadCliente);
    
       console.log('📍 Localidad del cliente:', window.localidadCliente);
    
    if (!window.localidadCliente) {
        mostrarNotificacion('⚠️ La dirección no tiene alcaldía/municipio o estado. Edítala para continuar.');
        return;
    }
    
    // ⭐ ETAPA 2 (opcional): Validar que la localidad sea "razonable"
    // (mínimo 3 letras, no solo números o símbolos)
    if (window.localidadCliente.length < 3 || /^[0-9\s]+$/.test(window.localidadCliente)) {
        mostrarNotificacion('⚠️ La alcaldía/municipio de tu dirección no parece válida. Edítala para continuar.');
        return;
    }
    
        if (window.proveedoresElegibles.length === 0) {
        // No hay proveedores para esta localidad → mostrar mensaje en resultsSection
        document.getElementById('pasoDireccionInicial').style.display = 'none';
        document.getElementById('menuCategorias').style.display = 'none';
        document.getElementById('searchSection').style.display = 'none';
        document.getElementById('resultsSection').style.display = 'block';
        
        document.getElementById('resultsContent').innerHTML = `
            <div class="empty-state">
                <i class="fas fa-map-marker-slash"></i>
                <h4>No hay productos disponibles para tu localidad</h4>
                <p>Contacta a tu asesor para habilitar la cobertura en tu zona.</p>
                <a href="https://wa.me/525540148827" target="_blank" class="btn-primary" style="display:inline-block; margin-top:1rem; padding:0.7rem 1.5rem; text-decoration:none;">
                    <i class="fab fa-whatsapp"></i> Contactar asesor
                </a>
            </div>
        `;
        return;
    }
    
        // Ocultar panel de dirección y mostrar buscador + categorías
    document.getElementById('pasoDireccionInicial').style.display = 'none';
    document.getElementById('menuCategorias').style.display = 'block';
    document.getElementById('searchSection').style.display = 'block';
    document.getElementById('resultsSection').style.display = 'block';
    
     // ⭐ ETAPA 2: Resetear categoría activa al cambiar de dirección
    // (la categoría previa puede no tener productos en la nueva localidad)
    categoriaActiva = null;
    window.categoriaActivaRuta = [];   // ⭐ ETAPA 10
    
        // Inicializar categorías
    renderizarMenuCategorias();
    
    // ⭐ ETAPA 6: Inicializar filtros de marca
    renderizarFiltrosMarca();
    
    mostrarNotificacion('✅ Dirección seleccionada: ' + dir.nombre);
}

function abrirModalDireccionInicial() {
    const modal = document.getElementById('modalDireccion');
    if (!modal) return;
    
    // Modo "inicial"
    window._modoModalDireccion = 'inicial';
    
    // Configurar modal para modo inicial
    document.getElementById('modalDireccionTitulo').textContent = '📦 Registrar nueva dirección';
    document.getElementById('modalDireccionSubtitulo').textContent = 'Ingresa los datos de tu nueva dirección de entrega';
    document.getElementById('modalDireccionModoPago').style.display = 'none';
    document.getElementById('modalDireccionModoInicial').style.display = 'block';
    
    // Limpiar campos
    document.getElementById('dirGuardarNombre').value = '';
    document.getElementById('dirCalle').value = '';
    document.getElementById('dirColonia').value = '';
    document.getElementById('dirAlcaldia').value = '';
    document.getElementById('dirEstado').value = '';
    document.getElementById('dirCP').value = '';
    document.getElementById('dirMaps').value = '';
    document.getElementById('dirTelefono').value = '';
    document.getElementById('dirNombreRecibe').value = '';
    
    document.getElementById('modalDireccionMensaje').innerHTML = '';
    document.getElementById('modalDireccionMensaje').style.display = 'none';
    
    modal.classList.add('active');
}

// ⭐ ETAPA 10: Menú de categorías jerárquico de N niveles
// - Construye un árbol de categorías a partir de categoriasGlobales.
// - Renderiza el Nivel 1 como botones principales.
// - Al hacer clic en un Nivel 1, muestra sus subniveles (Nivel 2, 3, ...) como botones secundarios.
// - El usuario navega hasta el último nivel disponible y ahí se filtran los productos.
// - La ruta seleccionada se guarda en window.categoriaActivaRuta (array de niveles).
function renderizarMenuCategorias() {
    const container = document.getElementById('botonesCategorias');
    if (!container) return;
    
    if (!Array.isArray(categoriasGlobales) || categoriasGlobales.length === 0) {
        container.innerHTML = '<p style="color:var(--text-gray); font-size:0.85rem;">Cargando categorías...</p>';
        return;
    }
    
    const productosElegibles = productosGlobales.filter(p => productoTieneProveedorElegible(p));
    
    // Construir el árbol completo a partir de categoriasGlobales
    // Estructura: { nombreNivel: { _esUltimo: bool, _ultimoNivel: str, _subniveles: { ... } } }
    const arbol = {};
    categoriasGlobales.forEach(cat => {
        const niveles = [cat.nivel1, cat.nivel2, cat.nivel3, cat.nivel4, cat.nivel5, cat.nivel6, cat.nivel7].filter(n => n !== '');
        if (niveles.length === 0) return;
        
        // Solo incluir si hay al menos un producto elegible en su último nivel
        const tieneProductosElegibles = productosElegibles.some(p => p.categoria === cat.ultimoNivel);
        if (!tieneProductosElegibles) return;
        
        let actual = arbol;
        niveles.forEach((nivel, idx) => {
            if (!actual[nivel]) {
                actual[nivel] = {
                    _esUltimo: (idx === niveles.length - 1),
                    _ultimoNivel: cat.ultimoNivel,
                    _subniveles: {}
                };
            }
            actual = actual[nivel]._subniveles;
        });
    });
    
    const rutaActual = window.categoriaActivaRuta || [];
    
    // ============================================
    // Renderizar Nivel 1 (botones principales)
    // ============================================
    const nivel1Keys = Object.keys(arbol).sort();
    
    let html = `
        <button onclick="seleccionarCategoriaPorRuta([])" 
                class="btn-categoria ${rutaActual.length === 0 ? 'active' : ''}"
                style="padding: 0.6rem 1.5rem; border-radius: 50px; border: 2px solid #e2e8f0; background: ${rutaActual.length === 0 ? 'var(--accent-orange)' : 'white'}; color: ${rutaActual.length === 0 ? 'white' : 'var(--primary-dark)'}; font-weight: 600; cursor: pointer; transition: all 0.3s; font-family: 'Inter', sans-serif;">
            Todas
        </button>
    `;
    
    nivel1Keys.forEach(n1 => {
        const nodo = arbol[n1];
        const tieneSubniveles = Object.keys(nodo._subniveles).length > 0;
        const estaEnRuta = rutaActual.length >= 1 && rutaActual[0] === n1;
        const nuevaRuta = [n1];
        const nuevaRutaJson = JSON.stringify(nuevaRuta).replace(/"/g, '&quot;');
        
        html += `
            <button onclick="seleccionarCategoriaPorRuta(${nuevaRutaJson})" 
                    class="btn-categoria ${estaEnRuta ? 'active' : ''}"
                    style="padding: 0.6rem 1.5rem; border-radius: 50px; border: 2px solid #e2e8f0; background: ${estaEnRuta ? 'var(--accent-orange)' : 'white'}; color: ${estaEnRuta ? 'white' : 'var(--primary-dark)'}; font-weight: 600; cursor: pointer; transition: all 0.3s; font-family: 'Inter', sans-serif;">
                ${escapeHtml(n1)}
                ${tieneSubniveles ? ' ▾' : ''}
            </button>
        `;
    });
    
    // ============================================
    // Renderizar subniveles de la ruta actual (Nivel 2, 3, 4, ...)
    // ============================================
    if (rutaActual.length > 0) {
        // Recorrer el árbol para encontrar el nodo actual y sus subniveles
        let nodoActual = null;
        let nivel = 1;
        
        for (let i = 0; i < rutaActual.length; i++) {
            const nivelNombre = rutaActual[i];
            
            if (i === 0) {
                nodoActual = arbol[nivelNombre] || null;
            } else if (nodoActual && nodoActual._subniveles && nodoActual._subniveles[nivelNombre]) {
                nodoActual = nodoActual._subniveles[nivelNombre];
            } else {
                nodoActual = null;
                break;
            }
            nivel++;
        }
        
        // Mostrar los subniveles del nodo actual
        if (nodoActual && nodoActual._subniveles && Object.keys(nodoActual._subniveles).length > 0) {
            const subKeys = Object.keys(nodoActual._subniveles).sort();
            
            html += `
                <div style="width:100%; margin-top:0.75rem; padding-top:0.75rem; border-top:1px dashed #e2e8f0;">
                    <p style="font-size:0.75rem; color:var(--text-gray); margin-bottom:0.5rem; font-weight:600;">
                        ${escapeHtml(rutaActual.join(' › '))} › Subcategorías:
                    </p>
                    <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            `;
            
            subKeys.forEach(sub => {
                const nodoSub = nodoActual._subniveles[sub];
                const tieneSubsub = Object.keys(nodoSub._subniveles).length > 0;
                const estaEnRuta = rutaActual.length > nivel - 1 && rutaActual[nivel - 1] === sub;
                
                const nuevaRuta = [...rutaActual, sub];
                const nuevaRutaJson = JSON.stringify(nuevaRuta).replace(/"/g, '&quot;');
                
                html += `
                    <button onclick="seleccionarCategoriaPorRuta(${nuevaRutaJson})" 
                            class="btn-categoria ${estaEnRuta ? 'active' : ''}"
                            style="padding: 0.4rem 1rem; border-radius: 50px; border: 2px solid #e2e8f0; background: ${estaEnRuta ? 'var(--primary-blue)' : 'white'}; color: ${estaEnRuta ? 'white' : 'var(--text-gray)'}; font-weight: 500; cursor: pointer; transition: all 0.3s; font-family: 'Inter', sans-serif; font-size:0.85rem;">
                        ${escapeHtml(sub)}
                        ${tieneSubsub ? ' ▾' : ''}
                    </button>
                `;
            });
            
            html += `</div></div>`;
        }
    }
    
    container.innerHTML = html;
}

// ⭐ ETAPA 10: Seleccionar una categoría por su ruta completa
// - ruta = [] → "Todas" (sin filtro de categoría)
// - ruta = ['Sistema de construcción ligera'] → muestra subniveles de ese Nivel 1
// - ruta = ['Sistema de construcción ligera', 'Perfiles galvanizados'] → muestra subniveles de ese Nivel 2
// - ruta = ['Sistema de construcción ligera', 'Perfiles galvanizados', 'Poste Estructural'] → filtra productos
function seleccionarCategoriaPorRuta(ruta) {
    if (!Array.isArray(ruta)) ruta = [];
    window.categoriaActivaRuta = ruta;
    
    // Si la ruta está vacía, mostramos todos los productos
    if (ruta.length === 0) {
        categoriaActiva = null;
        categoriaActivaNivel1 = null;
        renderizarMenuCategorias();
        renderizarFiltrosMarca();
        buscarProductos();
        return;
    }
    
    // Determinar si la ruta corresponde a un "último nivel" (tiene productos) o a un nivel intermedio
    const esUltimoNivel = categoriasGlobales.some(c => {
        const nivelesCat = [c.nivel1, c.nivel2, c.nivel3, c.nivel4, c.nivel5, c.nivel6, c.nivel7].filter(n => n !== '');
        if (ruta.length !== nivelesCat.length) return false;
        for (let i = 0; i < ruta.length; i++) {
            if (ruta[i] !== nivelesCat[i]) return false;
        }
        return true;
    });
    
    if (esUltimoNivel) {
        // Es un último nivel → filtrar productos por ese nombre
        categoriaActiva = ruta[ruta.length - 1];
    } else {
        // Es un nivel intermedio → solo mostrar subniveles, no filtrar
        categoriaActiva = null;
    }
    
    categoriaActivaNivel1 = ruta[0];
    
    renderizarMenuCategorias();
    renderizarFiltrosMarca();
    buscarProductos();
}

// ⭐ ETAPA 10: Compatibilidad con el código viejo (botón "Limpiar", etc.)
function seleccionarCategoria(cat) {
    window.categoriaActivaRuta = cat ? [cat] : [];
    categoriaActiva = cat;
    categoriaActivaNivel1 = cat;
    renderizarMenuCategorias();
    renderizarFiltrosMarca();
    buscarProductos();
}
// ============================================
// ⭐ ETAPA 2: LOCALIDAD DEL CLIENTE Y PROVEEDORES ELEGIBLES
// ============================================

// Determina la localidad del cliente a partir de la dirección seleccionada
// Regla: si el Estado (columna F) es CDMX → "CDMX"; si no → Alcaldía/Municipio (columna E)
function determinarLocalidadCliente(dir) {
    if (!dir) return '';
    const estadoResuelto = resolverLocalidad(dir.estado);
    if (estadoResuelto === 'CDMX') return 'CDMX';
    return resolverLocalidad(dir.alcaldia);
}

// Calcula la lista de proveedores que surten en la localidad dada
function calcularProveedoresElegibles(localidad) {
    if (!localidad) return [];
    if (!Array.isArray(condicionesProveedorGlobales)) return [];

    return condicionesProveedorGlobales
        .filter(c => c.localidades.some(l => localidadCoincide(localidad, l)))
        .map(c => c.proveedor);
}

// Verifica si un producto tiene al menos un proveedor elegible para la localidad actual
// Un producto es elegible si su proveedor 1, 2 o 3 está en window.proveedoresElegibles
function productoTieneProveedorElegible(producto) {
    if (!producto) return false;
    if (!window.proveedoresElegibles || window.proveedoresElegibles.length === 0) return false;

    const proveedoresProducto = [
        producto.proveedorVertiz,   // I
        producto.proveedorCoacalco, // X
        producto.proveedor3         // AC
    ].filter(Boolean).map(p => String(p).trim()).filter(Boolean);

    return proveedoresProducto.some(p => window.proveedoresElegibles.includes(p));
}
// ============================================
// ⭐ ETAPA 3: SELECCIÓN DE PROVEEDOR POR PRODUCTO
// ============================================

// Devuelve el objeto de condición de un proveedor (o null)
function obtenerCondicionProveedor(nombreProveedor) {
    if (!nombreProveedor) return null;
    return condicionesProveedorGlobales.find(c => c.proveedor === nombreProveedor) || null;
}

// Devuelve la lista de proveedores elegibles para un producto (intersección con la localidad)
function obtenerProveedoresElegiblesProducto(producto) {
    if (!producto || !window.proveedoresElegibles) return [];
    
    const proveedoresProducto = [
        producto.proveedorVertiz,   // I
        producto.proveedorCoacalco, // X
        producto.proveedor3         // AC
    ].filter(Boolean).map(p => String(p).trim()).filter(Boolean);
    
    return proveedoresProducto.filter(p => window.proveedoresElegibles.includes(p));
}

// Calcula el importe total de un proveedor dentro de un carrito
function calcularImporteProveedorEnCarrito(proveedor, carritoActual) {
    return carritoActual
        .filter(item => item.proveedorElegido === proveedor && !item.esEnvio)
        .reduce((sum, item) => sum + (item.importe || 0), 0);
}

// ⭐ ETAPA 5: Selección de proveedor respetando el orden del Sheet (I → X → AC)
// Se elige el primer candidato en orden que cumpla con:
//   - Cobertura en la localidad (ya filtrado por obtenerProveedoresElegiblesProducto)
//   - Peso máximo del proveedor (columna B de Condiciones)
// Si el primero falla por peso máximo, se pasa al siguiente.
function seleccionarProveedorParaProducto(producto, carritoActual) {
    if (!producto) return null;
    
    const candidatos = obtenerProveedoresElegiblesProducto(producto);
    if (candidatos.length === 0) return null;
    if (candidatos.length === 1) return candidatos[0];
    
       // Calcular el peso del grupo del proveedor en el carrito actual
    const categoriaNorm = normalizarLocalidad(producto.categoria || '');
    const esEstucoAdhesivo = (categoriaNorm === 'estucos' || categoriaNorm === 'adhesivos');
    
    // Recorrer candidatos en orden (I → X → AC)
    for (let i = 0; i < candidatos.length; i++) {
        const prov = candidatos[i];
        const cond = obtenerCondicionProveedor(prov);
        
        if (!cond) {
            // Sin condición registrada, no se puede validar peso. Se acepta.
            return prov;
        }
        
        // Validar peso máximo del proveedor (solo si aplica)
        if (esEstucoAdhesivo && producto.pesoCondicion === 'SI' && cond.pesoMaximo !== null) {
            // Peso del proveedor en el carrito actual.
            // Incluye TODOS los items del proveedor (incluido el item actual si ya está en el carrito).
            // Si el item aún NO está en el carrito (caso de agregarAlCarrito), sumamos su peso aquí.
            let pesoProveedorEnCarrito = 0;
            let itemActualYaEnCarrito = false;
            
            carritoActual.forEach(it => {
                if (it.esEnvio) return;
                if (it.proveedorElegido !== prov) return;
                const prod = productosGlobales.find(p => p.clave === it.clave);
                if (prod && prod.pesoCondicion === 'SI' && prod.peso > 0) {
                    pesoProveedorEnCarrito += prod.peso * it.cantidad;
                    if (it.clave === producto.clave) {
                        itemActualYaEnCarrito = true;
                    }
                }
            });
            
            // Si el item actual NO está en carritoActual (agregarAlCarrito con item nuevo),
            // sumar el peso de 1 unidad (que es lo que se va a agregar).
            // Si el item actual SÍ está en carritoActual (actualizarItemCarrito), no sumar nada:
            // el peso ya está contado con la cantidad actual.
            const pesoItemNuevo = itemActualYaEnCarrito
                ? 0
                : (producto.pesoCondicion === 'SI' && producto.peso > 0 ? producto.peso : 0);
            
            const pesoTotal = pesoProveedorEnCarrito + pesoItemNuevo;
            
                        if (pesoTotal > cond.pesoMaximo) {
                // Este proveedor no puede surtir todo el pedido. Pasar al siguiente.
                // ⭐ ETAPA 5: NO loguear el nombre del proveedor (dato interno)
                continue;
            }
        }
        
        // El proveedor cumple, es el elegido
        return prov;
    }
    
       // Si ninguno cumple (todos exceden peso máximo), devolver el primero como fallback
    // (en Etapa 4 se bloqueará con el mensaje de tonelada)
    // ⭐ ETAPA 5: NO loguear el nombre del proveedor (dato interno)
    return candidatos[0];
}
// ============================================
// ⭐ ETAPA 4: CÁLCULO DE ENVÍO CONSOLIDADO
// ============================================

// Calcula el envío consolidado del carrito.
// Devuelve { envioTotal, detalles: [{ proveedor, costoEnvio, importeProveedor, montoEnvioGratis }], proveedoresQueCobran: [...] }
function calcularEnvioConsolidado(carritoActual) {
    const resultado = {
        envioTotal: 0,
        detalles: [],
        proveedoresQueCobran: []
    };
    
    if (!Array.isArray(carritoActual) || carritoActual.length === 0) return resultado;
    if (!Array.isArray(condicionesProveedorGlobales)) return resultado;
    
    // Agrupar items por proveedorElegido (ignorar líneas de envío)
    const itemsPorProveedor = new Map();
    carritoActual.forEach(item => {
        if (item.esEnvio) return;
        if (!item.proveedorElegido) return;
        if (!itemsPorProveedor.has(item.proveedorElegido)) {
            itemsPorProveedor.set(item.proveedorElegido, []);
        }
        itemsPorProveedor.get(item.proveedorElegido).push(item);
    });
    
    // Para cada proveedor con items, calcular si aplica envío
    itemsPorProveedor.forEach((items, proveedor) => {
        const cond = obtenerCondicionProveedor(proveedor);
        if (!cond) return;
        if (cond.costoEnvio === null) return; // No cobra envío
        
        const importeProveedor = items.reduce((sum, item) => sum + (item.importe || 0), 0);
        
        // ¿Alcanza envío gratis?
        let aplicaEnvio = true;
        if (cond.montoEnvioGratis !== null && importeProveedor >= cond.montoEnvioGratis) {
            aplicaEnvio = false;
        }
        
        resultado.detalles.push({
            proveedor: proveedor,
            costoEnvio: cond.costoEnvio,
            importeProveedor: importeProveedor,
            montoEnvioGratis: cond.montoEnvioGratis,
            aplicaEnvio: aplicaEnvio
        });
        
        if (aplicaEnvio) {
            resultado.envioTotal += cond.costoEnvio;
            resultado.proveedoresQueCobran.push({
                proveedor: proveedor,
                costoEnvio: cond.costoEnvio
            });
        }
    });
    
    return resultado;
}

// Devuelve true si el carrito ya tiene una línea de envío
function carritoTieneLineaEnvio(carritoActual) {
    return carritoActual.some(item => item.esEnvio === true);
}

// Sincroniza la línea de envío en el carrito (la agrega, actualiza o elimina según corresponda)
// Devuelve el carrito modificado (no muta el original).
function sincronizarLineaEnvio(carritoActual) {
    // ⭐ Unificar proveedores para estucos y adhesivos antes de evaluar
    let carritoUnificado = unificarProveedoresEstucosAdhesivos(carritoActual);

    // 1. Quitar línea de envío existente (se recalcula desde cero)
    const carritoSinEnvio = carritoUnificado.filter(item => !item.esEnvio);
    
    // 2. Calcular envío consolidado
    const envio = calcularEnvioConsolidado(carritoSinEnvio);
    
    // 3. Si no hay envío, devolver sin línea
    if (envio.envioTotal <= 0) return carritoSinEnvio;
    
    // 4. Agregar línea de envío
    const lineaEnvio = {
        clave: '__ENVIO__',
        nombre: 'Envío',
        descripcion: '',
        precio: envio.envioTotal,
        precioCompra: 0,
        cantidad: 1,
        descuento: 0,
        importe: envio.envioTotal,
        personalizado: false,
        pesoCondicion: 'NO',
        peso: 0,
        requiereMinPiezas: false,
        minPiezas: 0,
        pxv: '',
        descuentoVolumenP: 0,
        descuentoVolumenQ: 0,
        proveedorElegido: envio.proveedoresQueCobran.length === 1
            ? envio.proveedoresQueCobran[0].proveedor
            : '',
        esEnvio: true,
        proveedoresQueCobran: envio.proveedoresQueCobran
    };
    
    return [...carritoSinEnvio, lineaEnvio];
}
// ============================================
// ⭐ ETAPA 4: VALIDACIÓN DE TONELADA POR PROVEEDOR (Estucos/Adhesivos con peso)
// ============================================

// Verifica si la tonelada combinada se cumple por proveedor.
// Devuelve {
//   cumple: boolean,
//   grupos: [{ proveedor, pesoTotal, items, cumple }],
//   mensaje: string,
//   recomendaciones: [{ proveedor, productosSugeridos }]
// }
function verificarPesoMinimoPorProveedor(carritoActual) {
    const resultado = {
        cumple: true,
        grupos: [],
        mensaje: '',
        recomendaciones: []
    };
    
    if (!Array.isArray(carritoActual) || carritoActual.length === 0) return resultado;
    
    // Unificar proveedores primero para que sumen los kilos bajo el mismo proveedor común
    let carritoUnificado = unificarProveedoresEstucosAdhesivos(carritoActual);

    // Filtrar solo productos Estuco/Adhesivo con peso (ignorar línea de envío)
    const itemsEstucoPeso = carritoUnificado.filter(item => {
        if (item.esEnvio) return false;
        if (item.pesoCondicion !== 'SI' || !item.peso || item.peso <= 0) return false;
        const producto = productosGlobales.find(p => p.clave === item.clave);
        if (!producto) return false;
        const catNorm = String(producto.categoria || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return (catNorm.includes('estucos') || catNorm.includes('estuco') || catNorm.includes('adhesivos') || catNorm.includes('adhesivo'));
    });
    
    if (itemsEstucoPeso.length === 0) return resultado; // No aplica
    
    // Agrupar por proveedorElegido
    const gruposMap = new Map();
    itemsEstucoPeso.forEach(item => {
        const prov = item.proveedorElegido || '(sin proveedor)';
        if (!gruposMap.has(prov)) gruposMap.set(prov, []); // <-- CORREGIDO (.set)
        gruposMap.get(prov).push(item);
    });
    
    // Calcular peso por grupo
    const grupos = [];
    gruposMap.forEach((items, proveedor) => {
        const pesoTotal = items.reduce((sum, item) => sum + (item.peso * item.cantidad), 0);
        grupos.push({
            proveedor: proveedor,
            pesoTotal: pesoTotal,
            items: items,
            cumple: pesoTotal >= PESO_MINIMO_TONELADA
        });
    });
    
    resultado.grupos = grupos;
    
    // ¿Algún grupo cumple?
    const algunGrupoCumple = grupos.some(g => g.cumple);
    resultado.cumple = algunGrupoCumple;
    
    if (algunGrupoCumple) {
        return resultado;
    }
    
    // Ningún grupo cumple: construir mensaje
    if (grupos.length === 1) {
        const g = grupos[0];
        const faltante = PESO_MINIMO_TONELADA - g.pesoTotal;
        resultado.mensaje = `⚠️ Peso insuficiente. Tienes ${g.pesoTotal.toFixed(2)} kg, faltan ${faltante.toFixed(2)} kg para la tonelada (${PESO_MINIMO_TONELADA} kg).`;
        
        const sugeridos = productosGlobales.filter(p => {
            if (typeof productoTieneProveedorElegible === 'function' && !productoTieneProveedorElegible(p)) return false;
            const catNorm = String(p.categoria || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            if (!catNorm.includes('estuco') && !catNorm.includes('adhesivo')) return false;
            if (p.pesoCondicion !== 'SI' || !p.peso || p.peso <= 0) return false;
            const provs = [p.proveedorVertiz, p.proveedorCoacalco, p.proveedor3].filter(Boolean).map(x => String(x).trim());
            return provs.includes(g.proveedor);
        }).slice(0, 3);
        
        if (sugeridos.length > 0) {
            resultado.recomendaciones.push({
                productosSugeridos: sugeridos.map(p => p.nombre)
            });
        }
    } else {
        const totalPeso = grupos.reduce((s, g) => s + g.pesoTotal, 0);
        resultado.mensaje = `⚠️ La tonelada combinada debe ser con un solo proveedor. Tienes ${totalPeso.toFixed(2)} kg en total, pero ningún proveedor alcanza la tonelada por sí solo.`;
    }
    
    return resultado;
}
// ============================================
// ⭐ ETAPA 6: FILTROS DE PRODUCTOS
// ============================================

// ⭐ ETAPA 6 (fix): Llena el select de marcas con las marcas disponibles
// en la categoría activa (o todas las categorías si no hay filtro de categoría).
function renderizarFiltrosMarca() {
    const select = document.getElementById('filtroMarca');
    if (!select) return;
    
    // Productos elegibles para la localidad actual
    let productosElegibles = productosGlobales.filter(p => productoTieneProveedorElegible(p));
    
    // Si hay categoría activa, filtrar por esa categoría
    if (categoriaActiva) {
        productosElegibles = productosElegibles.filter(p => p.categoria === categoriaActiva);
    }
    
    // Extraer marcas únicas (trim, no vacías, ordenadas)
    const marcas = [...new Set(
        productosElegibles
            .map(p => String(p.marca || '').trim())
            .filter(Boolean)
    )].sort();
    
    // Guardar la selección actual
    const seleccionActual = select.value;
    
    select.innerHTML = '<option value="">Todas las marcas</option>';
    marcas.forEach(marca => {
        const option = document.createElement('option');
        option.value = marca;
        option.textContent = marca;
        select.appendChild(option);
    });
    
    // Restaurar selección solo si la marca sigue disponible
    if (seleccionActual && marcas.includes(seleccionActual)) {
        select.value = seleccionActual;
    } else {
        // Si la marca ya no está disponible, resetear a "Todas"
        select.value = '';
    }
}
// ============================================
// ⭐ ETAPA 6 (fix): COMPATIBILIDAD DE ESTUCOS/ADHESIVOS
// ============================================

// Devuelve el set de proveedores que pueden surtir TODOS los items de
// Estuco/Adhesivo actualmente en el carrito.
// Si no hay items de Estuco/Adhesivo en el carrito, devuelve null
// (sin restricción).
function obtenerProveedoresCompatiblesCarrito() {
    const itemsReales = carrito.filter(i => !i.esEnvio);
    
    // Filtrar solo Estucos/Adhesivos
    const itemsEstuco = itemsReales.filter(item => {
        const producto = productosGlobales.find(p => p.clave === item.clave);
        if (!producto) return false;
        const catNorm = normalizarLocalidad(producto.categoria || '');
        return (catNorm === 'estucos' || catNorm === 'adhesivos');
    });
    
    if (itemsEstuco.length === 0) return null; // sin restricción
    
    // Para cada item, obtener los proveedores que pueden surtirlo
    // (intersección de sus proveedores I/X/AC con los elegibles para la localidad)
    let proveedoresComunes = null;
    
    for (const item of itemsEstuco) {
        const producto = productosGlobales.find(p => p.clave === item.clave);
        if (!producto) continue;
        
        const proveedoresProducto = [
            producto.proveedorVertiz,
            producto.proveedorCoacalco,
            producto.proveedor3
        ].filter(Boolean).map(p => String(p).trim()).filter(Boolean);
        
        const elegibles = proveedoresProducto.filter(p => 
            window.proveedoresElegibles && window.proveedoresElegibles.includes(p)
        );
        
        if (proveedoresComunes === null) {
            proveedoresComunes = new Set(elegibles);
        } else {
            // Intersección
            const nuevaInterseccion = new Set();
            elegibles.forEach(p => {
                if (proveedoresComunes.has(p)) nuevaInterseccion.add(p);
            });
            proveedoresComunes = nuevaInterseccion;
        }
        
        if (proveedoresComunes.size === 0) return proveedoresComunes; // incompatible desde ya
    }
    
    return proveedoresComunes;
}

// Devuelve true si el producto puede convivir con los Estucos/Adhesivos del carrito.
// - Si el producto no es Estuco/Adhesivo → siempre true.
// - Si no hay Estucos/Adhesivos en el carrito → siempre true.
// - Si hay Estucos/Adhesivos → el producto debe tener al menos un proveedor
//   en común con la intersección del carrito.
function productoEsCompatibleConCarrito(producto) {
    if (!producto) return true;
    
    const catNorm = normalizarLocalidad(producto.categoria || '');
    const esEstucoAdhesivo = (catNorm === 'estucos' || catNorm === 'adhesivos');
    
    if (!esEstucoAdhesivo) return true; // no aplica restricción
    
    const comunesCarrito = obtenerProveedoresCompatiblesCarrito();
    if (comunesCarrito === null) return true; // no hay estucos/adhesivos en el carrito
    
    if (comunesCarrito.size === 0) return false; // intersección vacía (no debería pasar)
    
    const proveedoresProducto = [
        producto.proveedorVertiz,
        producto.proveedorCoacalco,
        producto.proveedor3
    ].filter(Boolean).map(p => String(p).trim()).filter(Boolean);
    
    // El producto es compatible si al menos uno de sus proveedores está en la intersección
    return proveedoresProducto.some(p => comunesCarrito.has(p));
}
// ============================================
// ⭐ ETAPA 8: Actualización automática de datos cada 5 minutos
// - Refresca productos, precios especiales y condiciones de proveedores.
// - Si hay productos en el carrito, recalcula precios y proveedores SIN perder cantidades.
// - Se PAUSA si el cliente tiene un modal abierto (para no interrumpir).
// - Se PAUSA si el cliente está escribiendo en un input (para no borrar lo que escribe).
// ============================================

const INTERVALO_ACTUALIZACION_MS = 5 * 60 * 1000; // 5 minutos
let intervaloActualizacion = null;

// Verifica si hay algún modal abierto (para pausar la actualización)
function hayModalAbierto() {
    const modales = document.querySelectorAll('.modal-overlay.active');
    return modales.length > 0;
}

// Verifica si el cliente está escribiendo en un input
function clienteEstaEscribiendo() {
    const activo = document.activeElement;
    if (!activo) return false;
    const tag = activo.tagName ? activo.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        // Solo pausar si está dentro de un modal o en el buscador
        return true;
    }
    return false;
}

// Refresca los datos críticos sin interrumpir al cliente
async function actualizarDatosEnTiempoReal() {
    // Pausar si hay modal abierto o el cliente está escribiendo
    if (hayModalAbierto()) {
        console.log('⏸️ Actualización pausada: hay un modal abierto');
        return;
    }
    if (clienteEstaEscribiendo()) {
        console.log('⏸️ Actualización pausada: el cliente está escribiendo');
        return;
    }
    
    try {
        console.log('🔄 Actualización automática en tiempo real...');
        
        // 1. Recargar productos (precios, descripciones, disponibilidad, etc.)
        const productosAntes = JSON.parse(JSON.stringify(productosGlobales));
        await cargarProductos();
        
        // 2. Recargar precios especiales (si el cliente tiene alguno asignado)
        await cargarPreciosEspeciales();
        
        // 3. Recargar condiciones de proveedores (por si cambió algún peso máximo, costo de envío, etc.)
        await cargarCondicionesProveedor();
        
        // 4. Si hay productos en el carrito, recalcular precios y proveedores
        if (carrito.length > 0) {
            const itemsReales = carrito.filter(i => !i.esEnvio);
            
            for (const item of itemsReales) {
                const producto = productosGlobales.find(p => p.clave === item.clave);
                if (!producto) {
                    // El producto ya no existe o se desactivó. Quitarlo del carrito.
                    console.warn(`⚠️ Producto ${item.clave} ya no disponible. Quitando del carrito.`);
                    carrito = carrito.filter(i => i.clave !== item.clave);
                    continue;
                }
                
                // Recalcular precio final (por si cambió el precio de lista o el precio especial)
                const precioFinal = obtenerPrecioFinal(producto);
                const descuento = calcularDescuentoProducto(producto, item.cantidad);
                
                // Actualizar precio y descuento del item
                item.precio = precioFinal.precio;
                item.descuento = descuento;
                item.importe = precioFinal.precio * item.cantidad * (1 - descuento / 100);
                item.personalizado = precioFinal.personalizado;
                
                // Recalcular proveedor elegido (por si cambió el peso máximo, la localidad o los proveedores)
                const carritoSinItem = carrito.filter(i => i.clave !== item.clave && !i.esEnvio);
                const nuevoProveedor = seleccionarProveedorParaProducto(producto, carritoSinItem);
                if (nuevoProveedor) {
                    item.proveedorElegido = nuevoProveedor;
                }
            }
            
            // Sincronizar línea de envío (por si cambió el costo de envío o el monto mínimo)
            carrito = sincronizarLineaEnvio(carrito);
        }
        
        // 5. Refrescar la lista de productos visibles (si está en la vista principal)
        if (document.getElementById('resultsSection') && 
            document.getElementById('resultsSection').style.display !== 'none' &&
            document.getElementById('searchInput')) {
            buscarProductos();
        }
        
        // 6. Refrescar el carrito (si hay productos)
        if (carrito.length > 0) {
            renderizarCarrito();
        }
        
        // 7. Refrescar el menú de categorías (por si cambió la disponibilidad)
        if (document.getElementById('botonesCategorias')) {
            renderizarMenuCategorias();
            renderizarFiltrosMarca();
        }
        
        console.log('✅ Actualización automática completada');
        
    } catch (error) {
        console.error('❌ Error en actualización automática:', error);
        // No interrumpir al cliente si falla. Solo loguear.
    }
}

// Inicia el intervalo de actualización
function iniciarActualizacionAutomatica() {
    if (intervaloActualizacion) {
        clearInterval(intervaloActualizacion);
    }
    
    // ⭐ ETAPA 8: Solo actualizar si la pestaña está visible
    // (evita consumir cuota de Apps Script cuando el cliente no está mirando)
    intervaloActualizacion = setInterval(() => {
        if (!document.hidden) {
            actualizarDatosEnTiempoReal();
        }
    }, INTERVALO_ACTUALIZACION_MS);
    
    console.log(`🔄 Actualización automática activada (cada ${INTERVALO_ACTUALIZACION_MS / 60000} minutos, pausada si la pestaña no está visible)`);
    
    // ⭐ ETAPA 8: Cuando el cliente vuelve a la pestaña, actualizar inmediatamente
    if (!window._listenerVisibility) {
        window._listenerVisibility = true;
        document.addEventListener('visibilitychange', function() {
            if (!document.hidden) {
                console.log('👁️ Pestaña visible de nuevo. Actualizando datos...');
                actualizarDatosEnTiempoReal();
            } else {
                console.log('👁️ Pestaña oculta. Actualización automática pausada.');
            }
        });
    }
}
// ============================================
// ⭐ ETAPA 9: Calcular el precio del cliente con la nueva lógica
// Replica EXACTAMENTE la lógica del backend (crearPedido en Apps Script Ventas).
// Reglas (en orden de prioridad):
//   1. PRECIO ESPECIAL: si existe, se aplica ANTES de cualquier otra regla.
//   2. Si columna E (na) es "N/A" → precio = precioCompra del proveedor (sin margen)
//   3. Si columna E (na) es "-" → precio = precioCompra × (1 + %giro/100)
//   4. Si columna E (na) es número → precio = D × (1 - número/100)
//   5. Si columna E (na) está vacía → precio = D × (1 - descuentoBaseCliente/100)
// Devuelve un objeto con:
//   - precioBase: D (precio de lista)
//   - precioCompra: precio de compra del proveedor que surtió
//   - precioCliente: precio subtotal del cliente (sin IVA)
//   - descuentoPorcentaje: % de descuento sobre D
//   - descuentoMonto: $ de descuento sobre D (unitario)
//   - tipoCalculo: qué caso se aplicó
//   - personalizado: true si fue precio especial
// ============================================
function calcularPrecioClienteFrontend(producto, cantidad, proveedorElegido) {
    if (!producto) {
        return {
            precioBase: 0,
            precioCompra: 0,
            precioCliente: 0,
            descuentoPorcentaje: 0,
            descuentoMonto: 0,
            tipoCalculo: 'sin_producto',
            personalizado: false
        };
    }
    
    const precioCompraReal = obtenerPrecioCompraPorProveedorFrontend(producto, proveedorElegido);
    const precioBaseD = producto.precio || 0;
    
    const clienteCodigo = clienteData ? clienteData.codigo : null;
    const precioEspecial = preciosEspecialesGlobales.find(p => 
        p.codigoCliente === clienteCodigo && 
        p.claveProducto === producto.clave
    );
    
    let precioCliente = 0;
    let descuentoPorcentaje = 0;
    let descuentoMonto = 0;
    let personalizado = false;
    let tipoCalculo = '';
    
    // ⭐ CASO 1 — PRECIO ESPECIAL (prioridad absoluta)
    if (precioEspecial && precioEspecial.precioPersonalizado !== undefined && precioEspecial.precioPersonalizado !== null) {
        precioCliente = parseFloat(precioEspecial.precioPersonalizado) || precioBaseD;
        personalizado = true;
        tipoCalculo = 'precio_especial';
        descuentoMonto = Math.max(0, precioBaseD - precioCliente);
        descuentoPorcentaje = precioBaseD > 0 ? (descuentoMonto / precioBaseD) * 100 : 0;
    }
    // ⭐ CASO 2 en adelante: solo se evalúa si NO hay precio especial
    else {
        const naRaw = String(producto.na || '').trim();
        const naUpper = naRaw.toUpperCase();
        
        if (naUpper === 'N/A') {
            precioCliente = precioCompraReal;
            tipoCalculo = 'precio_compra_sin_margen';
            descuentoMonto = Math.max(0, precioBaseD - precioCliente);
            descuentoPorcentaje = precioBaseD > 0 ? (descuentoMonto / precioBaseD) * 100 : 0;
        }
        else if (naRaw === '-') {
            const porcentajeMargen = obtenerPorcentajeMargenPorGiroFrontend(producto, clienteData ? clienteData.giro : '');
            precioCliente = precioCompraReal * (1 + porcentajeMargen / 100);
            tipoCalculo = 'margen_sobre_compra';
            descuentoMonto = Math.max(0, precioBaseD - precioCliente);
            descuentoPorcentaje = precioBaseD > 0 ? (descuentoMonto / precioBaseD) * 100 : 0;
        }
        else if (naRaw !== '' && !isNaN(parseFloat(naRaw))) {
            const naNumero = parseFloat(naRaw);
            precioCliente = precioBaseD * (1 - naNumero / 100);
            tipoCalculo = 'descuento_sobre_D';
            descuentoPorcentaje = naNumero;
            descuentoMonto = precioBaseD * (naNumero / 100);
        }
        else {
            const descBase = clienteData ? (clienteData.descuento || 0) : 0;
            precioCliente = precioBaseD * (1 - descBase / 100);
            tipoCalculo = 'descuento_base_cliente';
            descuentoPorcentaje = descBase;
            descuentoMonto = precioBaseD * (descBase / 100);
        }
    }
    
    // Descuento por volumen (PXV + peso)
    if (producto.pxv === 'PXV' && producto.pesoCondicion === 'SI') {
        let descuentoAdicional = 0;
        if (cantidad >= 250 && producto.descuentoVolumenQ > 0) {
            descuentoAdicional = producto.descuentoVolumenQ;
        } else if (cantidad >= 150 && producto.descuentoVolumenP > 0) {
            descuentoAdicional = producto.descuentoVolumenP;
        }
        if (descuentoAdicional > 0) {
            const descuentoAdicionalMonto = precioCliente * (descuentoAdicional / 100);
            precioCliente = precioCliente - descuentoAdicionalMonto;
            descuentoPorcentaje += descuentoAdicional;
            descuentoMonto += descuentoAdicionalMonto;
        }
    }
    
        return {
        precioBase: precioBaseD,
        precioCompra: precioCompraReal,
        precioCliente: precioCliente,
        descuentoPorcentaje: Math.round(descuentoPorcentaje * 100) / 100,  // ⭐ 2 decimales
        descuentoMonto: Math.round(descuentoMonto * 100) / 100,            // ⭐ 2 decimales
        tipoCalculo: tipoCalculo,
        personalizado: personalizado
    };
}

// ============================================
// ⭐ ETAPA 9: Obtener el precio de compra del proveedor que surtió (frontend)
// ============================================
function obtenerPrecioCompraPorProveedorFrontend(producto, proveedorElegido) {
    if (!producto) return 0;
    
    const prov = String(proveedorElegido || '').trim();
    if (!prov) return producto.precioCompra || 0;
    
    const prov1 = String(producto.proveedorVertiz || '').trim();
    if (prov1 && prov === prov1) return producto.precioCompra || 0;
    
    const prov2 = String(producto.proveedorCoacalco || '').trim();
    if (prov2 && prov === prov2) return producto.precioCompraProveedor2 || 0;
    
    const prov3 = String(producto.proveedor3 || '').trim();
    if (prov3 && prov === prov3) return producto.precioCompraProveedor3 || 0;
    
    return producto.precioCompra || 0;
}

// ============================================
// ⭐ ETAPA 9: Obtener el % de margen según el giro (frontend)
// ⭐ FIX: Detecta si el valor viene como fracción (0.0125) o como número (1.25)
// ============================================
function obtenerPorcentajeMargenPorGiroFrontend(producto, giroCliente) {
    if (!producto) return 0;
    
    const giro = String(giroCliente || '').trim();
    if (!giro) return 0;
    
    let valor = 0;
    
    if (giro === 'Público en general' || giro === 'Público') {
        valor = producto.descuentoPublico || 0;
    } else if (giro === 'Trabajador') {
        valor = producto.descuentoTrabajador || 0;
    } else if (giro === 'Arquitecto' || giro === 'Inmobiliaria') {
        valor = producto.descuentoArquitecto || 0;
    } else if (giro === 'Constructora') {
        valor = producto.descuentoConstructora || 0;
    } else if (giro === 'Distribuidor') {
        valor = producto.descuentoDistribuidor || 0;
    } else {
        return 0;
    }
    
    // ⭐ FIX: Si el valor es menor a 1, asumimos que viene en formato fracción (0.0125 → 1.25)
    // Si es mayor o igual a 1, asumimos que ya es el porcentaje directo (1.25 → 1.25)
    const num = parseFloat(valor) || 0;
    if (num > 0 && num < 1) {
        return num * 100;  // Convertir fracción a porcentaje
    }
    return num;
}
// ============================================
// ⭐ PETICIÓN C: MODAL DE DESGLOSE DE PAGO
// ============================================

function abrirModalDesglose() {
    const itemsReales = carrito.filter(i => !i.esEnvio);
    if (itemsReales.length === 0) {
        mostrarNotificacion('⚠️ El carrito está vacío');
        return;
    }

    // Calcular subtotal de productos
    let subtotalProductos = 0;
    itemsReales.forEach(item => {
        subtotalProductos += item.importe;
    });

    // Obtener el envío calculado (si existe)
    const lineaEnvio = carrito.find(i => i.esEnvio);
    const envio = lineaEnvio ? lineaEnvio.importe : 0;
    const subtotalConEnvio = subtotalProductos + envio;
    const iva = subtotalConEnvio * 0.16;
    const total = subtotalConEnvio + iva;

    // Llenar el desglose
    const contenedor = document.getElementById('desgloseContenido');
    let html = `
        <p style="display:flex; justify-content:space-between; margin:0.3rem 0;">
            <span>Subtotal productos:</span>
            <strong>${formatoMexicano(subtotalProductos)}</strong>
        </p>
    `;
    if (envio > 0) {
        html += `
            <p style="display:flex; justify-content:space-between; margin:0.3rem 0;">
                <span>Envío:</span>
                <strong>${formatoMexicano(envio)}</strong>
            </p>
        `;
    }
    html += `
        <p style="display:flex; justify-content:space-between; margin:0.3rem 0;">
            <span>Subtotal con envío:</span>
            <strong>${formatoMexicano(subtotalConEnvio)}</strong>
        </p>
        <p style="display:flex; justify-content:space-between; margin:0.3rem 0;">
            <span>IVA (16%):</span>
            <strong>${formatoMexicano(iva)}</strong>
        </p>
        <p style="display:flex; justify-content:space-between; margin:0.5rem 0 0 0; font-size:1.2rem; font-weight:800; color:var(--primary-dark); border-top:2px solid #e2e8f0; padding-top:0.5rem;">
            <span>Total:</span>
            <strong>${formatoMexicano(total)}</strong>
        </p>
    `;
    contenedor.innerHTML = html;

   // ⭐ Aviso de envío gratis (con categoría MADRE real y monto faltante dinámico)
    const avisoDiv = document.getElementById('avisoEnvioGratis');
    const textoAviso = document.getElementById('textoAvisoEnvio');
    if (envio > 0) {
        const envioResult = calcularEnvioConsolidado(itemsReales);
        let mensajesAviso = [];

        envioResult.detalles.forEach(det => {
            if (det.aplicaEnvio) {
                // Obtener items de este proveedor específico que cobra envío
                const itemsProv = itemsReales.filter(i => i.proveedorElegido === det.proveedor);
                
                // Obtener categorías madre únicas de los productos de este proveedor
                const categoriasMadreSet = new Set();
                itemsProv.forEach(item => {
                    const prod = productosGlobales.find(p => p.clave === item.clave);
                    if (!prod) return;
                    const catProd = prod.categoria || '';
                    
                    let catMadre = catProd;
                    if (catProd && Array.isArray(categoriasGlobales) && categoriasGlobales.length > 0) {
                        const filaCat = categoriasGlobales.find(c => {
                            return (c.nivel2 === catProd) ||
                                   (c.nivel3 === catProd) ||
                                   (c.nivel4 === catProd) ||
                                   (c.nivel5 === catProd) ||
                                   (c.nivel6 === catProd) ||
                                   (c.nivel7 === catProd) ||
                                   (c.ultimoNivel === catProd);
                        });
                        if (filaCat && filaCat.nivel1) {
                            catMadre = filaCat.nivel1;
                        }
                    }
                    if (catMadre) categoriasMadreSet.add(catMadre);
                });

                const nombreCategoria = categoriasMadreSet.size > 0 ? Array.from(categoriasMadreSet).join(', ') : 'esta categoría';
                
                // Calcular cuánto falta para el envío gratis de este proveedor en particular
                if (det.montoEnvioGratis !== null && det.montoEnvioGratis > 0) {
                    const faltante = det.montoEnvioGratis - det.importeProveedor;
                    if (faltante > 0) {
                        mensajesAviso.push(`En la categoría "${nombreCategoria}" puedes obtener envío gratis si agregas ${formatoMexicano(faltante)} más en productos.`);
                    } else {
                        mensajesAviso.push(`En la categoría "${nombreCategoria}" aplica un costo de envío de ${formatoMexicano(det.costoEnvio)}.`);
                    }
                } else {
                    mensajesAviso.push(`En la categoría "${nombreCategoria}" aplica un costo de envío de ${formatoMexicano(det.costoEnvio)}.`);
                }
            }
        });

        if (mensajesAviso.length > 0) {
            textoAviso.innerHTML = mensajesAviso.join('<br>');
            avisoDiv.style.display = 'block';
        } else {
            avisoDiv.style.display = 'none';
        }
    } else {
        avisoDiv.style.display = 'none';
    }

    // Abrir el modal
    document.getElementById('modalDesglosePago').classList.add('active');
}

function cerrarModalDesglose() {
    document.getElementById('modalDesglosePago').classList.remove('active');
}

function continuarDesdeDesglose() {
    // Cerrar este modal y continuar con el flujo normal
    cerrarModalDesglose();
    // Abrir el modal de dirección (flujo normal)
    abrirModalDireccion();
}
// =========================================================================
// ⭐ UNIFICAR PROVEEDOR COMÚN PARA ESTUCOS Y ADHESIVOS (FRONTEND)
// =========================================================================
function unificarProveedoresEstucosAdhesivos(carritoItems) {
    const itemsEstucos = carritoItems.filter(i => {
        if (i.esEnvio) return false;
        // Nota: Asegúrate de que 'productosGlobales' sea tu lista de productos cargada en la página
        const p = productosGlobales.find(prod => prod.clave === i.clave);
        if (!p) return false;
        const cat = String(p.categoria || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return cat.includes('estuco') || cat.includes('adhesivo');
    });
    
    if (itemsEstucos.length === 0) return carritoItems;
    
    let proveedoresComunes = null;
    itemsEstucos.forEach(it => {
        const prod = productosGlobales.find(p => p.clave === it.clave);
        if (!prod) return;
        // Asume que tienes una función en el frontend que obtiene los candidatos del producto
        const candidatos = obtenerProveedoresElegiblesProducto ? obtenerProveedoresElegiblesProducto(prod) : [prod.proveedorVertiz, prod.proveedorCoacalco].filter(Boolean);
        
        if (proveedoresComunes === null) {
            proveedoresComunes = new Set(candidatos);
        } else {
            const interseccion = new Set();
            candidatos.forEach(c => {
                if (proveedoresComunes.has(c)) interseccion.add(c);
            });
            proveedoresComunes = interseccion;
        }
    });
    
    if (proveedoresComunes && proveedoresComunes.size > 0) {
        const proveedorComun = Array.from(proveedoresComunes)[0];
        
        carritoItems.forEach(it => {
            if (it.esEnvio) return;
            const prod = productosGlobales.find(p => p.clave === it.clave);
            if (prod) {
                const cat = String(prod.categoria || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                if (cat.includes('estuco') || cat.includes('adhesivo')) {
                    it.proveedorElegido = proveedorComun;
                    
                    const precioFinal = obtenerPrecioFinal ? obtenerPrecioFinal(prod, proveedorComun) : { precio: prod.precio };
                    it.precio = precioFinal.precio;
                    it.importe = precioFinal.precio * it.cantidad;
                }
            }
        });
    }
    
    return carritoItems;
}
