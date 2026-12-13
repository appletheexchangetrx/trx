import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://axednjikcambzbkxyqpp.supabase.co'
const supabasePublishableKey = 'sb_publishable_Vysddy5_b0uZ3iKgnkDTIw_X5O1pBEd'

export const supabase = createClient(supabaseUrl, supabasePublishableKey)

export const SUPABASE_TABLES = {
  products: 'trx_products',
  customers: 'trx_customers',
  orders: 'trx_orders',
  orderItems: 'trx_order_items',
} as const
