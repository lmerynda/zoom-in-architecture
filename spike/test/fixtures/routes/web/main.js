// Three requests: a default GET to a POST route, a path under a prefix nothing mounts, and one that matches.
export const orders = () => fetch('/orders')
export const health = () => fetch('/admin/health')
export const info = () => fetch('/info')
