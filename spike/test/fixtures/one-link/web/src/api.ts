/** One client file calls every route of one controller: one map link carries them all. */
export const list = () => fetch("/api/orders").then(r => r.json())
export const pay = (id: string) => fetch(`/api/orders/${id}/pay`, { method: "POST" })
export const refund = (id: string) => fetch(`/api/orders/${id}/refund`, { method: "POST" })
