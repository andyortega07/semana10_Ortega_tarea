const API_URL = 'https://fakestoreapi.com/products';
const TIMEOUT_MS = 8000;
const MAX_RETRIES = 2;
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

class ErrorApi extends Error {
  constructor(tipo, mensaje, { status = null, cause = null } = {}) {
    super(mensaje, { cause });
    this.name = 'ErrorApi';
    this.tipo = tipo;
    this.status = status;
  }
}

const ui = {
  estado: document.querySelector('#estado'),
  productos: document.querySelector('#productos'),
  resumen: document.querySelector('#resumen'),
  filtro: document.querySelector('#filtro'),
  orden: document.querySelector('#orden'),
  cantidad: document.querySelector('#cantidad'),
  recargar: document.querySelector('#recargar'),
};
let catalogo = [];

function esperar(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function mensajePara(error) {
  switch (error.tipo) {
    case 'red': return 'No se pudo conectar. Revisa tu internet e inténtalo de nuevo.';
    case 'tiempo': return 'La API tardó demasiado en responder. Espera un momento y vuelve a cargar.';
    case 'cliente': return `La solicitud no se pudo completar (HTTP ${error.status}). Revisa la ruta o intenta más tarde.`;
    case 'servidor': return `La API tiene un problema temporal (HTTP ${error.status}). Inténtalo de nuevo en unos segundos.`;
    case 'datos': return 'La API respondió con datos incompletos o inesperados. Vuelve a intentarlo más tarde.';
    default: return 'Ocurrió un problema inesperado. Vuelve a intentarlo.';
  }
}

function clasificarEstado(status) {
  if (status === 429 || status >= 500 || status === 408) return 'servidor';
  if (status >= 400) return 'cliente';
  return 'otro';
}

async function solicitarConLimite(url) {
  const controller = new AbortController();
  let fueTimeout = false;
  const timer = setTimeout(() => {
    fueTimeout = true;
    controller.abort();
  }, TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new ErrorApi(clasificarEstado(response.status), `HTTP ${response.status}`, { status: response.status });
    }
    return await response.json();
  } catch (error) {
    if (error instanceof ErrorApi) throw error;
    if (fueTimeout || error.name === 'AbortError') {
      throw new ErrorApi('tiempo', 'Tiempo de espera excedido', { cause: error });
    }
    throw new ErrorApi('red', 'No hay conexión o la solicitud falló', { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

async function consumirProductos() {
  for (let intento = 0; ; intento += 1) {
    try {
      const datos = await solicitarConLimite(API_URL);
      if (!Array.isArray(datos)) throw new ErrorApi('datos', 'Se esperaba una lista');
      return datos;
    } catch (error) {
      const temporal = error.tipo === 'red' || error.tipo === 'tiempo' ||
        error.tipo === 'servidor' || (error.tipo === 'cliente' && error.status === 429);
      if (!temporal || intento >= MAX_RETRIES) throw error;
      const demora = error.status === 429 ? 2500 : 700 * (2 ** intento);
      await esperar(demora);
    }
  }
}

function adaptarProducto(producto) {
  if (!producto || typeof producto !== 'object' || typeof producto.id !== 'number' ||
      typeof producto.title !== 'string' || typeof producto.category !== 'string') {
    throw new ErrorApi('datos', 'Producto sin campos obligatorios');
  }
  const precioValido = typeof producto.price === 'number' && Number.isFinite(producto.price);
  return {
    id: producto.id,
    nombre: producto.title,
    precio: precioValido ? producto.price : null,
    categoria: producto.category,
    imagen: typeof producto.image === 'string' ? producto.image : '',
    descripcion: producto.description ?? 'Sin descripción disponible.',
    calificacion: producto.rating?.rate ?? 0,
    opiniones: producto.rating?.count ?? 0,
  };
}

function crearTarjeta(producto) {
  const article = document.createElement('article');
  article.className = 'card';
  const img = document.createElement('img');
  img.src = producto.imagen || 'https://placehold.co/300x220?text=Sin+imagen';
  img.alt = producto.nombre;
  img.loading = 'lazy';
  const category = document.createElement('p');
  category.className = 'category';
  category.textContent = producto.categoria;
  const title = document.createElement('h3');
  title.textContent = producto.nombre;
  const price = document.createElement('p');
  price.className = 'price';
  price.textContent = producto.precio === null ? 'Precio no disponible' : `$${producto.precio.toFixed(2)}`;
  const rating = document.createElement('p');
  rating.textContent = `Calificación: ${Number(producto.calificacion).toFixed(1)} / 5 · ${producto.opiniones} opiniones`;
  article.append(img, category, title, price, rating);
  return article;
}

function ordenar(items) {
  const copia = [...items];
  switch (ui.orden.value) {
    case 'precio-asc': return copia.sort((a, b) => (a.precio ?? Infinity) - (b.precio ?? Infinity));
    case 'rating-desc': return copia.sort((a, b) => b.calificacion - a.calificacion);
    case 'nombre-asc': return copia.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    default: return copia.sort((a, b) => (b.precio ?? -Infinity) - (a.precio ?? -Infinity));
  }
}

function renderizar() {
  const seleccion = ui.filtro.value;
  const filtrados = catalogo.filter(p => seleccion === 'todas' || p.categoria === seleccion);
  const ordenados = ordenar(filtrados);
  ui.productos.replaceChildren();
  ui.cantidad.textContent = `(${ordenados.length})`;
  if (ordenados.length === 0) {
    ui.estado.hidden = false;
    ui.estado.className = 'status empty';
    ui.estado.textContent = 'No hay productos para esta categoría.';
    return;
  }
  ui.estado.hidden = true;
  for (const producto of ordenados) ui.productos.append(crearTarjeta(producto));
}

function actualizarResumen() {
  const precios = catalogo.map(p => p.precio).filter(p => typeof p === 'number');
  const promedio = precios.length ? precios.reduce((suma, p) => suma + p, 0) / precios.length : 0;
  const top5 = [...catalogo].sort((a, b) => (b.precio ?? -Infinity) - (a.precio ?? -Infinity)).slice(0, 5);
  const top = top5.map((p, i) => `${i + 1}. ${p.nombre} ($${p.precio?.toFixed(2) ?? 'N/D'})`).join(' · ');
  ui.resumen.textContent = `${catalogo.length} productos · Precio promedio: $${promedio.toFixed(2)} · Top 5 por precio: ${top}`;
}

async function iniciar() {
  ui.estado.hidden = false;
  ui.estado.className = 'status';
  ui.estado.textContent = 'Cargando productos…';
  ui.productos.replaceChildren();
  ui.resumen.textContent = 'Cargando resumen…';
  ui.recargar.disabled = true;
  try {
    const originales = await consumirProductos();
    console.log('Datos originales recibidos:', originales);
    catalogo = originales.map(adaptarProducto);
    console.log('Datos adaptados:', catalogo);
    const categorias = [...new Set(catalogo.map(p => p.categoria))].sort();
    ui.filtro.replaceChildren(new Option('Todas las categorías', 'todas'));
    for (const categoria of categorias) ui.filtro.add(new Option(categoria, categoria));
    actualizarResumen();
    renderizar();
  } catch (error) {
    const tipado = error instanceof ErrorApi ? error : new ErrorApi('otro', error.message, { cause: error });
    ui.estado.hidden = false;
    ui.estado.className = 'status error';
    ui.estado.textContent = mensajePara(tipado);
    ui.resumen.textContent = 'El resumen no está disponible porque no se cargó el catálogo.';
    console.error('Error al cargar el catálogo:', tipado);
  } finally {
    ui.recargar.disabled = false;
  }
}

ui.filtro.addEventListener('change', renderizar);
ui.orden.addEventListener('change', renderizar);
ui.recargar.addEventListener('click', iniciar);
iniciar();
