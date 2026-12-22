// Public token pages validate their links through the API.
const tokenPagePrefixes = ['/d/', '/customer-form/', '/customer-evaluation/', '/maintenance-feedback/', '/purchase-quote/', '/customer-quote/', '/verify-employee/'];
export const isPublicRoute = (pathname) => pathname === '/login' || pathname === '/maintenance-track'
  || (typeof pathname === 'string' && tokenPagePrefixes.some((prefix) => pathname.startsWith(prefix)));
