
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "audit_events": {
                  Row: {
                    "action": string,"actor_id": string | null,"created_at": string,"entity": string,"entity_id": string | null,"id": string,"organization_id": string | null,"payload": NonNullable<Json>
                  }
                  Insert: {
                    "action": string,"actor_id"?: string | null,"created_at"?: string,"entity": string,"entity_id"?: string | null,"id"?: string,"organization_id"?: string | null,"payload"?: NonNullable<Json>
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"created_at"?: string,"entity"?: string,"entity_id"?: string | null,"id"?: string,"organization_id"?: string | null,"payload"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_events_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_movements": {
                  Row: {
                    "amount": number,"cash_session_id": string,"created_at": string,"created_by": string | null,"description": string | null,"expense_category": string | null,"id": string,"location_id": string,"occurred_at": string,"organization_id": string,"purchase_id": string | null,"sale_id": string | null,"status": string,"supplier_id": string | null,"type": string,"void_reason": string | null,"voided_at": string | null,"voided_by": string | null
                  }
                  Insert: {
                    "amount": number,"cash_session_id": string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"expense_category"?: string | null,"id"?: string,"location_id": string,"occurred_at"?: string,"organization_id": string,"purchase_id"?: string | null,"sale_id"?: string | null,"status"?: string,"supplier_id"?: string | null,"type": string,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"cash_session_id"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"expense_category"?: string | null,"id"?: string,"location_id"?: string,"occurred_at"?: string,"organization_id"?: string,"purchase_id"?: string | null,"sale_id"?: string | null,"status"?: string,"supplier_id"?: string | null,"type"?: string,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_movements_session_fkey"
      columns: ["cash_session_id","location_id","organization_id"]
isOneToOne: false
      referencedRelation: "cash_sessions"
      referencedColumns: ["id","location_id","organization_id"]
    },{
      foreignKeyName: "cash_movements_supplier_fkey"
      columns: ["supplier_id","organization_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"cash_registers": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"location_id": string,"name": string,"organization_id": string,"status": string
                  }
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"location_id": string,"name": string,"organization_id": string,"status"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"location_id"?: string,"name"?: string,"organization_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_registers_location_fkey"
      columns: ["location_id","organization_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"cash_sessions": {
                  Row: {
                    "cash_difference": number | null,"close_kind": string | null,"closed_at": string | null,"closed_by": string | null,"closing_snapshot": Json | null,"count_detail": Json | null,"counted_cash": number | null,"difference_note": string | null,"expected_cash": number | null,"id": string,"location_id": string,"opened_at": string,"opened_by": string | null,"opening_difference": number | null,"opening_expected": number | null,"opening_float": number,"organization_id": string,"previous_session_id": string | null,"register_id": string,"status": string
                  }
                  Insert: {
                    "cash_difference"?: number | null,"close_kind"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"closing_snapshot"?: Json | null,"count_detail"?: Json | null,"counted_cash"?: number | null,"difference_note"?: string | null,"expected_cash"?: number | null,"id"?: string,"location_id": string,"opened_at"?: string,"opened_by"?: string | null,"opening_difference"?: number | null,"opening_expected"?: number | null,"opening_float": number,"organization_id": string,"previous_session_id"?: string | null,"register_id": string,"status"?: string
                  }
                  Update: {
                    "cash_difference"?: number | null,"close_kind"?: string | null,"closed_at"?: string | null,"closed_by"?: string | null,"closing_snapshot"?: Json | null,"count_detail"?: Json | null,"counted_cash"?: number | null,"difference_note"?: string | null,"expected_cash"?: number | null,"id"?: string,"location_id"?: string,"opened_at"?: string,"opened_by"?: string | null,"opening_difference"?: number | null,"opening_expected"?: number | null,"opening_float"?: number,"organization_id"?: string,"previous_session_id"?: string | null,"register_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_sessions_previous_session_fkey"
      columns: ["previous_session_id","location_id","organization_id"]
isOneToOne: false
      referencedRelation: "cash_sessions"
      referencedColumns: ["id","location_id","organization_id"]
    },{
      foreignKeyName: "cash_sessions_register_fkey"
      columns: ["register_id","location_id","organization_id"]
isOneToOne: false
      referencedRelation: "cash_registers"
      referencedColumns: ["id","location_id","organization_id"]
    }
                  ]
                },"categories": {
                  Row: {
                    "created_at": string,"created_by": string | null,"expiry_warning_days": number | null,"id": string,"name": string,"organization_id": string,"updated_at": string
                  }
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"expiry_warning_days"?: number | null,"id"?: string,"name": string,"organization_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"expiry_warning_days"?: number | null,"id"?: string,"name"?: string,"organization_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "categories_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"locations": {
                  Row: {
                    "address": string | null,"created_at": string,"created_by": string | null,"id": string,"last_sale_number": number,"name": string,"organization_id": string,"status": string,"timezone": string | null
                  }
                  Insert: {
                    "address"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"last_sale_number"?: number,"name": string,"organization_id": string,"status"?: string,"timezone"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"last_sale_number"?: number,"name"?: string,"organization_id"?: string,"status"?: string,"timezone"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "locations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"membership_locations": {
                  Row: {
                    "created_at": string,"created_by": string | null,"location_id": string,"membership_id": string,"organization_id": string
                  }
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"location_id": string,"membership_id": string,"organization_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"location_id"?: string,"membership_id"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "membership_locations_location_fkey"
      columns: ["location_id","organization_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "membership_locations_membership_fkey"
      columns: ["membership_id","organization_id"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"memberships": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"organization_id": string,"role": string,"status": string,"user_id": string
                  }
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"role": string,"status"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"role"?: string,"status"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "memberships_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "cash_difference_tolerance": number,"created_at": string,"created_by": string | null,"expiry_critical_days": number,"expiry_warning_days": number,"id": string,"name": string,"sale_void_window_minutes": number,"slow_mover_days": number,"slug": string,"status": string,"timezone": string
                  }
                  Insert: {
                    "cash_difference_tolerance"?: number,"created_at"?: string,"created_by"?: string | null,"expiry_critical_days"?: number,"expiry_warning_days"?: number,"id"?: string,"name": string,"sale_void_window_minutes"?: number,"slow_mover_days"?: number,"slug": string,"status"?: string,"timezone"?: string
                  }
                  Update: {
                    "cash_difference_tolerance"?: number,"created_at"?: string,"created_by"?: string | null,"expiry_critical_days"?: number,"expiry_warning_days"?: number,"id"?: string,"name"?: string,"sale_void_window_minutes"?: number,"slow_mover_days"?: number,"slug"?: string,"status"?: string,"timezone"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_admins": {
                  Row: {
                    "created_at": string,"user_id": string
                  }
                  Insert: {
                    "created_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"price_changes": {
                  Row: {
                    "bulk_update_id": string | null,"changed_at": string,"changed_by": string | null,"id": string,"import_id": string | null,"new_price": number,"old_price": number | null,"organization_id": string,"product_id": string,"source": string
                  }
                  Insert: {
                    "bulk_update_id"?: string | null,"changed_at"?: string,"changed_by"?: string | null,"id"?: string,"import_id"?: string | null,"new_price": number,"old_price"?: number | null,"organization_id": string,"product_id": string,"source": string
                  }
                  Update: {
                    "bulk_update_id"?: string | null,"changed_at"?: string,"changed_by"?: string | null,"id"?: string,"import_id"?: string | null,"new_price"?: number,"old_price"?: number | null,"organization_id"?: string,"product_id"?: string,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "price_changes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "price_changes_product_id_organization_id_fkey"
      columns: ["product_id","organization_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"product_barcodes": {
                  Row: {
                    "barcode_key": string | null,"barcode_norm": string,"barcode_raw": string | null,"created_at": string,"created_by": string | null,"id": string,"is_primary": boolean,"organization_id": string,"product_id": string,"updated_at": string
                  }
                  Insert: {
                    "barcode_key"?: never,"barcode_norm": string,"barcode_raw"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_primary"?: boolean,"organization_id": string,"product_id": string,"updated_at"?: string
                  }
                  Update: {
                    "barcode_key"?: never,"barcode_norm"?: string,"barcode_raw"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"is_primary"?: boolean,"organization_id"?: string,"product_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_barcodes_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_barcodes_product_id_organization_id_fkey"
      columns: ["product_id","organization_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"product_location_settings": {
                  Row: {
                    "created_at": string,"created_by": string | null,"location_id": string,"min_stock": number | null,"organization_id": string,"product_id": string,"updated_at": string
                  }
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"location_id": string,"min_stock"?: number | null,"organization_id": string,"product_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"location_id"?: string,"min_stock"?: number | null,"organization_id"?: string,"product_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "product_location_settings_location_id_organization_id_fkey"
      columns: ["location_id","organization_id"]
isOneToOne: false
      referencedRelation: "locations"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "product_location_settings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "product_location_settings_product_id_organization_id_fkey"
      columns: ["product_id","organization_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"products": {
                  Row: {
                    "brand": string | null,"category_id": string | null,"created_at": string,"created_by": string | null,"id": string,"name": string,"organization_id": string,"preferred_supplier_id": string | null,"quick_sale_label": string | null,"quick_sale_position": number | null,"reference_cost": number | null,"reference_cost_source": string | null,"reference_cost_updated_at": string | null,"sale_price": number | null,"sale_price_updated_at": string | null,"status": string,"tracks_expiry": boolean,"tracks_stock": boolean,"unit": string,"updated_at": string
                  }
                  Insert: {
                    "brand"?: string | null,"category_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"organization_id": string,"preferred_supplier_id"?: string | null,"quick_sale_label"?: string | null,"quick_sale_position"?: number | null,"reference_cost"?: number | null,"reference_cost_source"?: string | null,"reference_cost_updated_at"?: string | null,"sale_price"?: number | null,"sale_price_updated_at"?: string | null,"status"?: string,"tracks_expiry"?: boolean,"tracks_stock"?: boolean,"unit"?: string,"updated_at"?: string
                  }
                  Update: {
                    "brand"?: string | null,"category_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"organization_id"?: string,"preferred_supplier_id"?: string | null,"quick_sale_label"?: string | null,"quick_sale_position"?: number | null,"reference_cost"?: number | null,"reference_cost_source"?: string | null,"reference_cost_updated_at"?: string | null,"sale_price"?: number | null,"sale_price_updated_at"?: string | null,"status"?: string,"tracks_expiry"?: boolean,"tracks_stock"?: boolean,"unit"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_category_id_organization_id_fkey"
      columns: ["category_id","organization_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "products_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "products_preferred_supplier_id_organization_id_fkey"
      columns: ["preferred_supplier_id","organization_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"full_name": string | null,"id": string
                  }
                  Insert: {
                    "created_at"?: string,"full_name"?: string | null,"id": string
                  }
                  Update: {
                    "created_at"?: string,"full_name"?: string | null,"id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"shared_products": {
                  Row: {
                    "barcode_key": string | null,"barcode_norm": string,"brand": string | null,"created_at": string,"id": string,"name": string,"presentation": string | null,"source": string,"source_ref": string | null,"status": string,"updated_at": string
                  }
                  Insert: {
                    "barcode_key"?: never,"barcode_norm": string,"brand"?: string | null,"created_at"?: string,"id"?: string,"name": string,"presentation"?: string | null,"source": string,"source_ref"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "barcode_key"?: never,"barcode_norm"?: string,"brand"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"presentation"?: string | null,"source"?: string,"source_ref"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"suppliers": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"name": string,"notes": string | null,"organization_id": string,"phone": string | null,"updated_at": string
                  }
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"notes"?: string | null,"organization_id": string,"phone"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"notes"?: string | null,"organization_id"?: string,"phone"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "suppliers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "admin_add_membership":
{ Args: { "p_location_ids"?: (string)[],"p_organization_id": string,"p_role": string,"p_user_id": string }; Returns: {
              "created_at": string,
"created_by": string | null,
"id": string,
"organization_id": string,
"role": string,
"status": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "memberships"
        isOneToOne: true
        isSetofReturn: false
      } },
"admin_approve_shared_product":
{ Args: { "p_barcode": string,"p_brand"?: string,"p_name": string,"p_presentation"?: string }; Returns: undefined
                           },
"admin_find_user_by_email":
{ Args: { "p_email": string }; Returns: {
              "email_confirmed": boolean,"user_id": string
            }[]
                           },
"admin_get_shared_product":
{ Args: { "p_barcode": string }; Returns: {
              "barcode_norm": string,"brand": string,"name": string,"presentation": string,"status": string
            }[]
                           },
"admin_list_members":
{ Args: { "p_organization_id": string }; Returns: {
              "created_at": string,"email": string,"full_name": string,"invitation_pending": boolean,"location_ids": (string)[],"membership_id": string,"role": string,"status": string,"user_id": string
            }[]
                           },
"admin_list_shared_product_queue":
{ Args: { "p_cursor"?: string,"p_limit"?: number }; Returns: {
              "barcode_key": string,"barcode_norm": string,"eligibility": string,"first_vote_at": string,"has_similar_names": boolean,"organization_count": number,"proposed_brands": (string)[],"proposed_names": (string)[]
            }[]
                           },
"admin_record_invitation":
{ Args: { "p_account": string,"p_delivery": string,"p_membership_id": string,"p_resend"?: boolean }; Returns: undefined
                           },
"admin_reject_shared_product_submission":
{ Args: { "p_barcode": string,"p_reason": string }; Returns: undefined
                           },
"admin_retire_shared_product":
{ Args: { "p_barcode": string,"p_reason": string }; Returns: undefined
                           },
"admin_run_shared_product_consensus":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"admin_update_shared_product":
{ Args: { "p_barcode": string,"p_brand"?: string,"p_name": string,"p_presentation"?: string }; Returns: undefined
                           },
"create_location":
{ Args: { "p_address"?: string,"p_name": string,"p_organization_id": string }; Returns: {
              "address": string | null,
"created_at": string,
"created_by": string | null,
"id": string,
"last_sale_number": number,
"name": string,
"organization_id": string,
"status": string,
"timezone": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "locations"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_organization":
{ Args: { "p_name": string,"p_slug": string,"p_timezone"?: string }; Returns: {
              "cash_difference_tolerance": number,
"created_at": string,
"created_by": string | null,
"expiry_critical_days": number,
"expiry_warning_days": number,
"id": string,
"name": string,
"sale_void_window_minutes": number,
"slow_mover_days": number,
"slug": string,
"status": string,
"timezone": string
            }
                          SetofOptions: {
        from: "*"
        to: "organizations"
        isOneToOne: true
        isSetofReturn: false
      } },
"load_shared_products":
{ Args: { "p_rows": Json,"p_source": string,"p_source_ref": string }; Returns: {
              "inserted": number,"skipped_ineligible": number,"skipped_protected": number,"updated": number
            }[]
                           },
"lookup_shared_product":
{ Args: { "p_barcode": string }; Returns: {
              "barcode_norm": string,"brand": string,"name": string,"presentation": string
            }[]
                           },
"open_cash_session":
{ Args: { "p_opening_float": number,"p_register_id": string }; Returns: {
              "cash_difference": number | null,
"close_kind": string | null,
"closed_at": string | null,
"closed_by": string | null,
"closing_snapshot": Json | null,
"count_detail": Json | null,
"counted_cash": number | null,
"difference_note": string | null,
"expected_cash": number | null,
"id": string,
"location_id": string,
"opened_at": string,
"opened_by": string | null,
"opening_difference": number | null,
"opening_expected": number | null,
"opening_float": number,
"organization_id": string,
"previous_session_id": string | null,
"register_id": string,
"status": string
            }
                          SetofOptions: {
        from: "*"
        to: "cash_sessions"
        isOneToOne: true
        isSetofReturn: false
      } },
"set_initial_sale_price":
{ Args: { "p_product_id": string,"p_sale_price": number }; Returns: {
              "brand": string | null,
"category_id": string | null,
"created_at": string,
"created_by": string | null,
"id": string,
"name": string,
"organization_id": string,
"preferred_supplier_id": string | null,
"quick_sale_label": string | null,
"quick_sale_position": number | null,
"reference_cost": number | null,
"reference_cost_source": string | null,
"reference_cost_updated_at": string | null,
"sale_price": number | null,
"sale_price_updated_at": string | null,
"status": string,
"tracks_expiry": boolean,
"tracks_stock": boolean,
"unit": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "products"
        isOneToOne: true
        isSetofReturn: false
      } }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
