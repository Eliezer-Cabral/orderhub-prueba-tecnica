export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export class ValidationError extends HttpError { constructor(m) { super(400, m); } }
export class CustomerNotFoundError extends HttpError { constructor(id) { super(404, `Cliente '${id}' no existe`); } }
export class CustomerInactiveError extends HttpError { constructor(id) { super(403, `Cliente '${id}' está inactivo`); } }
export class ProductNotFoundError extends HttpError { constructor(id) { super(422, `Producto '${id}' no existe en el catálogo`); } }
export class ConflictError extends HttpError { constructor(m) { super(409, m); } }
export class ExternalError extends HttpError { constructor(m) { super(502, m); } }
export class ExternalTimeoutError extends HttpError { constructor(m) { super(504, m); } }
export class DuplicateKeyError extends Error {}
