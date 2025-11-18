export function errorHandler(error, _req, res, _next) {
    const status = error.status ?? 500;
    if (status >= 500) {
        console.error('[Server] Unhandled error:', error);
    }
    res.status(status).json({
        error: error.message || 'Internal server error',
        details: error.details,
    });
}
