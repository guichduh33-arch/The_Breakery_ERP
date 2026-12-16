export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      accounting_mappings: {
        Row: {
          account_code: string
          created_at: string
          description: string | null
          is_active: boolean
          mapping_key: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_code: string
          created_at?: string
          description?: string | null
          is_active?: boolean
          mapping_key: string
          updated_at?: string
        }
        Update: {
          account_code?: string
          created_at?: string
          description?: string | null
          is_active?: boolean
          mapping_key?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "accounting_mappings_account_code_fkey"
            columns: ["account_code"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["code"]
          },
        ]
      }
      accounts: {
        Row: {
          account_class: number
          account_type: string
          balance_type: string
          cash_flow_section: Database["public"]["Enums"]["cash_flow_section"]
          code: string
          created_at: string
          deleted_at: string | null
          id: string
          is_active: boolean
          is_postable: boolean
          is_system: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_class: number
          account_type: string
          balance_type: string
          cash_flow_section?: Database["public"]["Enums"]["cash_flow_section"]
          code: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          is_postable?: boolean
          is_system?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          account_class?: number
          account_type?: string
          balance_type?: string
          cash_flow_section?: Database["public"]["Enums"]["cash_flow_section"]
          code?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          is_postable?: boolean
          is_system?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: number
          metadata: Json | null
          payload: Json | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: number
          metadata?: Json | null
          payload?: Json | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: number
          metadata?: Json | null
          payload?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      b2b_balance_adjustments: {
        Row: {
          allocation: NonNullable<Json>
          created_at: string
          created_by: string
          customer_id: string
          delta: number
          id: string
          idempotency_key: string | null
          journal_entry_id: string
          reason: string
          second_approver_id: string | null
        }
        ComputedFields: never
        Insert: {
          allocation?: NonNullable<Json>
          created_at?: string
          created_by: string
          customer_id: string
          delta: number
          id?: string
          idempotency_key?: string | null
          journal_entry_id: string
          reason: string
          second_approver_id?: string | null
        }
        Update: {
          allocation?: NonNullable<Json>
          created_at?: string
          created_by?: string
          customer_id?: string
          delta?: number
          id?: string
          idempotency_key?: string | null
          journal_entry_id?: string
          reason?: string
          second_approver_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "b2b_balance_adjustments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_balance_adjustments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_balance_adjustments_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_balance_adjustments_second_approver_id_fkey"
            columns: ["second_approver_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      b2b_order_edit_keys: {
        Row: {
          actor_id: string
          created_at: string
          idempotency_key: string
          order_id: string
          request: NonNullable<Json>
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          idempotency_key: string
          order_id: string
          request: NonNullable<Json>
          result: NonNullable<Json>
        }
        Update: {
          actor_id?: string
          created_at?: string
          idempotency_key?: string
          order_id?: string
          request?: NonNullable<Json>
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "b2b_order_edit_keys_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_order_edit_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_order_edit_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      b2b_order_stock_consumptions: {
        Row: {
          inventory_tracked: boolean
          legacy: boolean
          order_id: string
          product_id: string
          quantity: number
          unit: string
        }
        ComputedFields: never
        Insert: {
          inventory_tracked: boolean
          legacy?: boolean
          order_id: string
          product_id: string
          quantity: number
          unit: string
        }
        Update: {
          inventory_tracked?: boolean
          legacy?: boolean
          order_id?: string
          product_id?: string
          quantity?: number
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "b2b_order_stock_consumptions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_order_stock_consumptions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "b2b_order_stock_consumptions_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "b2b_order_stock_consumptions_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_order_stock_consumptions_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      b2b_payment_allocations: {
        Row: {
          adjustment_id: string | null
          amount_applied: number
          created_at: string
          id: string
          invoice_id: string
          payment_id: string | null
        }
        ComputedFields: never
        Insert: {
          adjustment_id?: string | null
          amount_applied: number
          created_at?: string
          id?: string
          invoice_id: string
          payment_id?: string | null
        }
        Update: {
          adjustment_id?: string | null
          amount_applied?: number
          created_at?: string
          id?: string
          invoice_id?: string
          payment_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "b2b_payment_allocations_adjustment_id_fkey"
            columns: ["adjustment_id"]
            isOneToOne: false
            referencedRelation: "b2b_balance_adjustments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_payment_allocations_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_payment_allocations_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "b2b_payment_allocations_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "b2b_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      b2b_payments: {
        Row: {
          allocation: NonNullable<Json>
          amount: number
          created_at: string
          created_by: string
          customer_id: string
          id: string
          idempotency_key: string | null
          journal_entry_id: string | null
          method: Database["public"]["Enums"]["payment_method"]
          notes: string | null
          paid_at: string
          payment_number: string
          proof_path: string | null
          reference: string | null
          void_journal_entry_id: string | null
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          allocation?: NonNullable<Json>
          amount: number
          created_at?: string
          created_by: string
          customer_id: string
          id?: string
          idempotency_key?: string | null
          journal_entry_id?: string | null
          method: Database["public"]["Enums"]["payment_method"]
          notes?: string | null
          paid_at?: string
          payment_number: string
          proof_path?: string | null
          reference?: string | null
          void_journal_entry_id?: string | null
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          allocation?: NonNullable<Json>
          amount?: number
          created_at?: string
          created_by?: string
          customer_id?: string
          id?: string
          idempotency_key?: string | null
          journal_entry_id?: string | null
          method?: Database["public"]["Enums"]["payment_method"]
          notes?: string | null
          paid_at?: string
          payment_number?: string
          proof_path?: string | null
          reference?: string | null
          void_journal_entry_id?: string | null
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "b2b_payments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_payments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_payments_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_payments_void_journal_entry_id_fkey"
            columns: ["void_journal_entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "b2b_payments_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      b2b_settings: {
        Row: {
          aging_buckets: NonNullable<Json>
          available_payment_terms: NonNullable<Json>
          critical_overdue_days: number
          default_payment_terms: string
          id: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          aging_buckets?: NonNullable<Json>
          available_payment_terms?: NonNullable<Json>
          critical_overdue_days?: number
          default_payment_terms?: string
          id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          aging_buckets?: NonNullable<Json>
          available_payment_terms?: NonNullable<Json>
          critical_overdue_days?: number
          default_payment_terms?: string
          id?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "b2b_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_reconciliation_bank_claims: {
        Row: {
          bank_line_id: string
          match_id: string
        }
        ComputedFields: never
        Insert: {
          bank_line_id: string
          match_id: string
        }
        Update: {
          bank_line_id?: string
          match_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_reconciliation_bank_claims_bank_line_id_fkey"
            columns: ["bank_line_id"]
            isOneToOne: true
            referencedRelation: "bank_statement_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_bank_claims_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliation_matches"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_reconciliation_clearing_claims: {
        Row: {
          bank_entry_id: string
          gl_line_id: string
        }
        ComputedFields: never
        Insert: {
          bank_entry_id: string
          gl_line_id: string
        }
        Update: {
          bank_entry_id?: string
          gl_line_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_reconciliation_clearing_claims_bank_entry_id_fkey"
            columns: ["bank_entry_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliation_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_clearing_claims_gl_line_id_fkey"
            columns: ["gl_line_id"]
            isOneToOne: true
            referencedRelation: "journal_entry_lines"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_reconciliation_entries: {
        Row: {
          bank_gl_line_id: string
          bank_gl_source_ids: string[]
          bank_line_ids: string[]
          clearing_line_ids: string[]
          created_at: string
          created_by: string
          fee_amount: number
          id: string
          journal_entry_id: string
          kind: string
          reconciliation_id: string
          reversal_journal_entry_id: string | null
          reversal_match_id: string | null
          reversal_reason: string | null
          reversed_at: string | null
          reversed_by: string | null
          unrecorded_sale_amount: number
        }
        ComputedFields: never
        Insert: {
          bank_gl_line_id: string
          bank_gl_source_ids?: string[]
          bank_line_ids: string[]
          clearing_line_ids: string[]
          created_at?: string
          created_by: string
          fee_amount: number
          id?: string
          journal_entry_id: string
          kind: string
          reconciliation_id: string
          reversal_journal_entry_id?: string | null
          reversal_match_id?: string | null
          reversal_reason?: string | null
          reversed_at?: string | null
          reversed_by?: string | null
          unrecorded_sale_amount?: number
        }
        Update: {
          bank_gl_line_id?: string
          bank_gl_source_ids?: string[]
          bank_line_ids?: string[]
          clearing_line_ids?: string[]
          created_at?: string
          created_by?: string
          fee_amount?: number
          id?: string
          journal_entry_id?: string
          kind?: string
          reconciliation_id?: string
          reversal_journal_entry_id?: string | null
          reversal_match_id?: string | null
          reversal_reason?: string | null
          reversed_at?: string | null
          reversed_by?: string | null
          unrecorded_sale_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "bank_reconciliation_entries_bank_gl_line_id_fkey"
            columns: ["bank_gl_line_id"]
            isOneToOne: true
            referencedRelation: "journal_entry_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_entries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_entries_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: true
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_entries_reconciliation_id_fkey"
            columns: ["reconciliation_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_entries_reversal_journal_entry_id_fkey"
            columns: ["reversal_journal_entry_id"]
            isOneToOne: true
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_entries_reversal_match_id_fkey"
            columns: ["reversal_match_id"]
            isOneToOne: true
            referencedRelation: "bank_reconciliation_matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_entries_reversed_by_fkey"
            columns: ["reversed_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_reconciliation_entry_bank_claims: {
        Row: {
          bank_entry_id: string
          bank_line_id: string
        }
        ComputedFields: never
        Insert: {
          bank_entry_id: string
          bank_line_id: string
        }
        Update: {
          bank_entry_id?: string
          bank_line_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_reconciliation_entry_bank_claims_bank_entry_id_fkey"
            columns: ["bank_entry_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliation_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_entry_bank_claims_bank_line_id_fkey"
            columns: ["bank_line_id"]
            isOneToOne: true
            referencedRelation: "bank_statement_lines"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_reconciliation_gl_claims: {
        Row: {
          gl_line_id: string
          match_id: string
        }
        ComputedFields: never
        Insert: {
          gl_line_id: string
          match_id: string
        }
        Update: {
          gl_line_id?: string
          match_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_reconciliation_gl_claims_gl_line_id_fkey"
            columns: ["gl_line_id"]
            isOneToOne: true
            referencedRelation: "journal_entry_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_gl_claims_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliation_matches"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_reconciliation_matches: {
        Row: {
          amount: number
          bank_line_ids: string[]
          created_at: string
          created_by: string
          gl_line_ids: string[]
          id: string
          reconciliation_id: string
          removal_reason: string | null
          removed_at: string | null
          removed_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          bank_line_ids: string[]
          created_at?: string
          created_by: string
          gl_line_ids: string[]
          id?: string
          reconciliation_id: string
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
        }
        Update: {
          amount?: number
          bank_line_ids?: string[]
          created_at?: string
          created_by?: string
          gl_line_ids?: string[]
          id?: string
          reconciliation_id?: string
          removal_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bank_reconciliation_matches_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_matches_reconciliation_id_fkey"
            columns: ["reconciliation_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_matches_removed_by_fkey"
            columns: ["removed_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_reconciliation_net_fee_claims: {
        Row: {
          bank_entry_id: string
          gl_line_id: string
        }
        ComputedFields: never
        Insert: {
          bank_entry_id: string
          gl_line_id: string
        }
        Update: {
          bank_entry_id?: string
          gl_line_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_reconciliation_net_fee_claims_bank_entry_id_fkey"
            columns: ["bank_entry_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliation_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_net_fee_claims_gl_line_id_fkey"
            columns: ["gl_line_id"]
            isOneToOne: true
            referencedRelation: "journal_entry_lines"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_reconciliation_operations: {
        Row: {
          actor_id: string
          created_at: string
          idempotency_key: string
          operation: string
          payload_sha256: string
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          idempotency_key: string
          operation: string
          payload_sha256: string
          result: NonNullable<Json>
        }
        Update: {
          actor_id?: string
          created_at?: string
          idempotency_key?: string
          operation?: string
          payload_sha256?: string
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "bank_reconciliation_operations_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_reconciliation_transit: {
        Row: {
          gl_line_id: string
          reason: string
          reconciliation_id: string
        }
        ComputedFields: never
        Insert: {
          gl_line_id: string
          reason: string
          reconciliation_id: string
        }
        Update: {
          gl_line_id?: string
          reason?: string
          reconciliation_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_reconciliation_transit_gl_line_id_fkey"
            columns: ["gl_line_id"]
            isOneToOne: false
            referencedRelation: "journal_entry_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliation_transit_reconciliation_id_fkey"
            columns: ["reconciliation_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliations"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_reconciliations: {
        Row: {
          account_id: string
          closing_balance: number | null
          created_at: string
          created_by: string
          currency: string
          finalized_at: string | null
          finalized_by: string | null
          id: string
          opening_balance: number | null
          period_end: string
          period_start: string
          snapshot: Json | null
          snapshot_sha256: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          closing_balance?: number | null
          created_at?: string
          created_by: string
          currency: string
          finalized_at?: string | null
          finalized_by?: string | null
          id?: string
          opening_balance?: number | null
          period_end: string
          period_start: string
          snapshot?: Json | null
          snapshot_sha256?: string | null
          status?: string
        }
        Update: {
          account_id?: string
          closing_balance?: number | null
          created_at?: string
          created_by?: string
          currency?: string
          finalized_at?: string | null
          finalized_by?: string | null
          id?: string
          opening_balance?: number | null
          period_end?: string
          period_start?: string
          snapshot?: Json | null
          snapshot_sha256?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_reconciliations_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_reconciliations_finalized_by_fkey"
            columns: ["finalized_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_statement_imports: {
        Row: {
          account_id: string
          created_at: string
          file_name: string
          first_date: string
          id: string
          last_date: string
          payload_sha256: string
          reconciliation_id: string
          sheet_name: string
          source_sha256: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          created_at?: string
          file_name: string
          first_date: string
          id?: string
          last_date: string
          payload_sha256: string
          reconciliation_id: string
          sheet_name: string
          source_sha256: string
        }
        Update: {
          account_id?: string
          created_at?: string
          file_name?: string
          first_date?: string
          id?: string
          last_date?: string
          payload_sha256?: string
          reconciliation_id?: string
          sheet_name?: string
          source_sha256?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_statement_imports_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_statement_imports_reconciliation_id_fkey"
            columns: ["reconciliation_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliations"
            referencedColumns: ["id"]
          },
        ]
      }
      bank_statement_lines: {
        Row: {
          amount: number
          balance: number | null
          description: string
          fingerprint: string
          id: string
          import_id: string
          ordinal: number
          reconciliation_id: string
          reference: string | null
          source_row: number
          transaction_date: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance?: number | null
          description: string
          fingerprint: string
          id?: string
          import_id: string
          ordinal?: never
          reconciliation_id: string
          reference?: string | null
          source_row: number
          transaction_date: string
        }
        Update: {
          amount?: number
          balance?: number | null
          description?: string
          fingerprint?: string
          id?: string
          import_id?: string
          ordinal?: never
          reconciliation_id?: string
          reference?: string | null
          source_row?: number
          transaction_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "bank_statement_lines_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "bank_statement_imports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bank_statement_lines_reconciliation_id_fkey"
            columns: ["reconciliation_id"]
            isOneToOne: false
            referencedRelation: "bank_reconciliations"
            referencedColumns: ["id"]
          },
        ]
      }
      business_config: {
        Row: {
          alert_email: string | null
          allow_negative_stock: boolean
          business_hours: NonNullable<Json>
          created_at: string
          currency: string
          display_count_blocks_close: boolean
          display_count_close_cutoff: string
          display_footer_message: string
          display_show_ready_orders: boolean
          display_showcase_product_ids: NonNullable<Json>
          display_slogan: string
          enabled_payment_methods: NonNullable<Json>
          fiscal_address: string | null
          id: number
          kds_auto_archive_minutes: number
          kds_urgent_threshold_minutes: number
          kds_warning_threshold_minutes: number
          kot_copies_barista: number
          kot_copies_display: number
          kot_copies_kitchen: number
          kot_copies_waiter: number
          logo_url: string | null
          loyalty_card_since: string | null
          loyalty_points_per_voucher: number
          loyalty_tranche_amount: number
          loyalty_voucher_value: number
          name: string
          npwp: string | null
          offline_payments_enabled: boolean
          payment_method_fees: NonNullable<Json>
          phone: string | null
          pin_lockout_minutes: number
          pin_max_failed: number
          pos_auto_open_drawer: boolean
          pos_auto_print_receipt: boolean
          pos_discount_presets: NonNullable<Json>
          pos_opening_cash_presets: NonNullable<Json>
          pos_quick_payment_amounts: NonNullable<Json>
          retail_tab_credit_limit_default: number
          shift_denomination_count_enabled: boolean
          shift_variance_pin_threshold_abs: number
          shift_variance_pin_threshold_pct: number
          shift_variance_threshold_abs: number
          shift_variance_threshold_pct: number
          store_credit_expiry_months: number
          tax_inclusive: boolean
          tax_rate: number
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alert_email?: string | null
          allow_negative_stock?: boolean
          business_hours?: NonNullable<Json>
          created_at?: string
          currency?: string
          display_count_blocks_close?: boolean
          display_count_close_cutoff?: string
          display_footer_message?: string
          display_show_ready_orders?: boolean
          display_showcase_product_ids?: NonNullable<Json>
          display_slogan?: string
          enabled_payment_methods?: NonNullable<Json>
          fiscal_address?: string | null
          id?: number
          kds_auto_archive_minutes?: number
          kds_urgent_threshold_minutes?: number
          kds_warning_threshold_minutes?: number
          kot_copies_barista?: number
          kot_copies_display?: number
          kot_copies_kitchen?: number
          kot_copies_waiter?: number
          logo_url?: string | null
          loyalty_card_since?: string | null
          loyalty_points_per_voucher?: number
          loyalty_tranche_amount?: number
          loyalty_voucher_value?: number
          name?: string
          npwp?: string | null
          offline_payments_enabled?: boolean
          payment_method_fees?: NonNullable<Json>
          phone?: string | null
          pin_lockout_minutes?: number
          pin_max_failed?: number
          pos_auto_open_drawer?: boolean
          pos_auto_print_receipt?: boolean
          pos_discount_presets?: NonNullable<Json>
          pos_opening_cash_presets?: NonNullable<Json>
          pos_quick_payment_amounts?: NonNullable<Json>
          retail_tab_credit_limit_default?: number
          shift_denomination_count_enabled?: boolean
          shift_variance_pin_threshold_abs?: number
          shift_variance_pin_threshold_pct?: number
          shift_variance_threshold_abs?: number
          shift_variance_threshold_pct?: number
          store_credit_expiry_months?: number
          tax_inclusive?: boolean
          tax_rate?: number
          timezone?: string
          updated_at?: string
        }
        Update: {
          alert_email?: string | null
          allow_negative_stock?: boolean
          business_hours?: NonNullable<Json>
          created_at?: string
          currency?: string
          display_count_blocks_close?: boolean
          display_count_close_cutoff?: string
          display_footer_message?: string
          display_show_ready_orders?: boolean
          display_showcase_product_ids?: NonNullable<Json>
          display_slogan?: string
          enabled_payment_methods?: NonNullable<Json>
          fiscal_address?: string | null
          id?: number
          kds_auto_archive_minutes?: number
          kds_urgent_threshold_minutes?: number
          kds_warning_threshold_minutes?: number
          kot_copies_barista?: number
          kot_copies_display?: number
          kot_copies_kitchen?: number
          kot_copies_waiter?: number
          logo_url?: string | null
          loyalty_card_since?: string | null
          loyalty_points_per_voucher?: number
          loyalty_tranche_amount?: number
          loyalty_voucher_value?: number
          name?: string
          npwp?: string | null
          offline_payments_enabled?: boolean
          payment_method_fees?: NonNullable<Json>
          phone?: string | null
          pin_lockout_minutes?: number
          pin_max_failed?: number
          pos_auto_open_drawer?: boolean
          pos_auto_print_receipt?: boolean
          pos_discount_presets?: NonNullable<Json>
          pos_opening_cash_presets?: NonNullable<Json>
          pos_quick_payment_amounts?: NonNullable<Json>
          retail_tab_credit_limit_default?: number
          shift_denomination_count_enabled?: boolean
          shift_variance_pin_threshold_abs?: number
          shift_variance_pin_threshold_pct?: number
          shift_variance_threshold_abs?: number
          shift_variance_threshold_pct?: number
          store_credit_expiry_months?: number
          tax_inclusive?: boolean
          tax_rate?: number
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      business_day_releases: {
        Row: {
          count_id: string
          day: string
          released_at: string
          released_by: string
        }
        ComputedFields: never
        Insert: {
          count_id: string
          day: string
          released_at?: string
          released_by: string
        }
        Update: {
          count_id?: string
          day?: string
          released_at?: string
          released_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_day_releases_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_day_releases_released_by_fkey"
            columns: ["released_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      business_day_visibility_config: {
        Row: {
          activated_on: string
          id: boolean
        }
        ComputedFields: never
        Insert: {
          activated_on?: string
          id?: boolean
        }
        Update: {
          activated_on?: string
          id?: boolean
        }
        Relationships: []
      }
      cash_journal_import_rows: {
        Row: {
          corrects_je_id: string | null
          created_at: string
          created_by: string
          entry_hash: string
          expense_id: string | null
          journal_entry_id: string
          source_key: string
          source_name: string
          source_sha256: string
        }
        ComputedFields: never
        Insert: {
          corrects_je_id?: string | null
          created_at?: string
          created_by: string
          entry_hash: string
          expense_id?: string | null
          journal_entry_id: string
          source_key: string
          source_name: string
          source_sha256: string
        }
        Update: {
          corrects_je_id?: string | null
          created_at?: string
          created_by?: string
          entry_hash?: string
          expense_id?: string | null
          journal_entry_id?: string
          source_key?: string
          source_name?: string
          source_sha256?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_journal_import_rows_corrects_je_id_fkey"
            columns: ["corrects_je_id"]
            isOneToOne: true
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_journal_import_rows_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_journal_import_rows_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: true
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_journal_import_rows_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: true
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_movement_idempotency_keys: {
        Row: {
          created_at: string
          idempotency_key: string
          je_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          idempotency_key: string
          je_id: string
        }
        Update: {
          created_at?: string
          idempotency_key?: string
          je_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_movement_idempotency_keys_je_id_fkey"
            columns: ["je_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_movements: {
        Row: {
          amount: number
          counterparty_account_id: string | null
          created_at: string
          created_by: string | null
          direction: string
          id: string
          idempotency_key: string | null
          reason: string
          reason_code: string | null
          session_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          counterparty_account_id?: string | null
          created_at?: string
          created_by?: string | null
          direction: string
          id?: string
          idempotency_key?: string | null
          reason: string
          reason_code?: string | null
          session_id: string
        }
        Update: {
          amount?: number
          counterparty_account_id?: string | null
          created_at?: string
          created_by?: string | null
          direction?: string
          id?: string
          idempotency_key?: string | null
          reason?: string
          reason_code?: string | null
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_movements_counterparty_account_id_fkey"
            columns: ["counterparty_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_movements_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "pos_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      catalog_import_idempotency_keys: {
        Row: {
          created_at: string
          created_by: string | null
          key: string
          report: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          key: string
          report: NonNullable<Json>
        }
        Update: {
          created_at?: string
          created_by?: string | null
          key?: string
          report?: NonNullable<Json>
        }
        Relationships: []
      }
      categories: {
        Row: {
          category_type: string
          created_at: string
          deleted_at: string | null
          dispatch_station: string
          id: string
          is_active: boolean
          kds_station: string
          name: string
          show_in_pos: boolean
          slug: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_type?: string
          created_at?: string
          deleted_at?: string | null
          dispatch_station?: string
          id?: string
          is_active?: boolean
          kds_station?: string
          name: string
          show_in_pos?: boolean
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          category_type?: string
          created_at?: string
          deleted_at?: string | null
          dispatch_station?: string
          id?: string
          is_active?: boolean
          kds_station?: string
          name?: string
          show_in_pos?: boolean
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      combo_group_options: {
        Row: {
          component_product_id: string
          created_at: string
          group_id: string
          id: string
          is_default: boolean
          sort_order: number
          surcharge: number
        }
        ComputedFields: never
        Insert: {
          component_product_id: string
          created_at?: string
          group_id: string
          id?: string
          is_default?: boolean
          sort_order?: number
          surcharge?: number
        }
        Update: {
          component_product_id?: string
          created_at?: string
          group_id?: string
          id?: string
          is_default?: boolean
          sort_order?: number
          surcharge?: number
        }
        Relationships: [
          {
            foreignKeyName: "combo_group_options_component_product_id_fkey"
            columns: ["component_product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "combo_group_options_component_product_id_fkey"
            columns: ["component_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "combo_group_options_component_product_id_fkey"
            columns: ["component_product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "combo_group_options_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "combo_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      combo_groups: {
        Row: {
          combo_product_id: string
          created_at: string
          group_type: string
          id: string
          is_required: boolean
          max_select: number
          min_select: number
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          combo_product_id: string
          created_at?: string
          group_type: string
          id?: string
          is_required?: boolean
          max_select?: number
          min_select?: number
          name: string
          sort_order?: number
        }
        Update: {
          combo_product_id?: string
          created_at?: string
          group_type?: string
          id?: string
          is_required?: boolean
          max_select?: number
          min_select?: number
          name?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "combo_groups_combo_product_id_fkey"
            columns: ["combo_product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "combo_groups_combo_product_id_fkey"
            columns: ["combo_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "combo_groups_combo_product_id_fkey"
            columns: ["combo_product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      combo_upsert_idempotency_keys: {
        Row: {
          combo_product_id: string
          created_at: string
          key: string
        }
        ComputedFields: never
        Insert: {
          combo_product_id: string
          created_at?: string
          key: string
        }
        Update: {
          combo_product_id?: string
          created_at?: string
          key?: string
        }
        Relationships: []
      }
      control_explanations: {
        Row: {
          business_day: string | null
          control_key: string
          created_at: string
          created_by: string
          id: string
          note: string
          removed_at: string | null
          removed_by: string | null
        }
        ComputedFields: never
        Insert: {
          business_day?: string | null
          control_key: string
          created_at?: string
          created_by: string
          id?: string
          note: string
          removed_at?: string | null
          removed_by?: string | null
        }
        Update: {
          business_day?: string | null
          control_key?: string
          created_at?: string
          created_by?: string
          id?: string
          note?: string
          removed_at?: string | null
          removed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "control_explanations_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "control_explanations_removed_by_fkey"
            columns: ["removed_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      counter_fire_idempotency_keys: {
        Row: {
          client_uuid: string
          created_at: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          client_uuid: string
          created_at?: string
          order_id: string
        }
        Update: {
          client_uuid?: string
          created_at?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "counter_fire_idempotency_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "counter_fire_idempotency_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      customer_categories: {
        Row: {
          color: string | null
          created_at: string
          deleted_at: string | null
          discount_percentage: number
          icon: string | null
          id: string
          is_active: boolean
          is_default: boolean
          loyalty_enabled: boolean
          name: string
          points_multiplier: number
          price_modifier_type: Database["public"]["Enums"]["price_modifier_type"]
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          discount_percentage?: number
          icon?: string | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          loyalty_enabled?: boolean
          name: string
          points_multiplier?: number
          price_modifier_type?: Database["public"]["Enums"]["price_modifier_type"]
          slug: string
          updated_at?: string
        }
        Update: {
          color?: string | null
          created_at?: string
          deleted_at?: string | null
          discount_percentage?: number
          icon?: string | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          loyalty_enabled?: boolean
          name?: string
          points_multiplier?: number
          price_modifier_type?: Database["public"]["Enums"]["price_modifier_type"]
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      customer_product_prices: {
        Row: {
          created_at: string
          customer_id: string
          price: number
          product_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          price: number
          product_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          price?: number
          product_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_product_prices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_product_prices_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "customer_product_prices_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_product_prices_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      customer_store_credit_ledger: {
        Row: {
          balance_after: number
          created_at: string
          created_by: string | null
          customer_id: string
          delta: number
          expires_at: string | null
          id: string
          idempotency_key: string | null
          reference_id: string | null
          reference_type: string | null
          source: string
        }
        ComputedFields: never
        Insert: {
          balance_after: number
          created_at?: string
          created_by?: string | null
          customer_id: string
          delta: number
          expires_at?: string | null
          id?: string
          idempotency_key?: string | null
          reference_id?: string | null
          reference_type?: string | null
          source: string
        }
        Update: {
          balance_after?: number
          created_at?: string
          created_by?: string | null
          customer_id?: string
          delta?: number
          expires_at?: string | null
          id?: string
          idempotency_key?: string | null
          reference_id?: string | null
          reference_type?: string | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_store_credit_ledger_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_store_credit_ledger_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          b2b_company_name: string | null
          b2b_credit_limit: number | null
          b2b_current_balance: number
          b2b_payment_terms_days: number | null
          b2b_tax_id: string | null
          birth_date: string | null
          category_id: string | null
          created_at: string
          customer_type: Database["public"]["Enums"]["customer_type"]
          deleted_at: string | null
          email: string | null
          id: string
          last_visit_at: string | null
          lifetime_points: number
          loyalty_points: number
          marketing_consent: boolean
          name: string
          phone: string | null
          retail_credit_limit: number | null
          store_credit_balance: number
          total_spent: number
          total_visits: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          b2b_company_name?: string | null
          b2b_credit_limit?: number | null
          b2b_current_balance?: number
          b2b_payment_terms_days?: number | null
          b2b_tax_id?: string | null
          birth_date?: string | null
          category_id?: string | null
          created_at?: string
          customer_type?: Database["public"]["Enums"]["customer_type"]
          deleted_at?: string | null
          email?: string | null
          id?: string
          last_visit_at?: string | null
          lifetime_points?: number
          loyalty_points?: number
          marketing_consent?: boolean
          name: string
          phone?: string | null
          retail_credit_limit?: number | null
          store_credit_balance?: number
          total_spent?: number
          total_visits?: number
          updated_at?: string
        }
        Update: {
          b2b_company_name?: string | null
          b2b_credit_limit?: number | null
          b2b_current_balance?: number
          b2b_payment_terms_days?: number | null
          b2b_tax_id?: string | null
          birth_date?: string | null
          category_id?: string | null
          created_at?: string
          customer_type?: Database["public"]["Enums"]["customer_type"]
          deleted_at?: string | null
          email?: string | null
          id?: string
          last_visit_at?: string | null
          lifetime_points?: number
          loyalty_points?: number
          marketing_consent?: boolean
          name?: string
          phone?: string | null
          retail_credit_limit?: number | null
          store_credit_balance?: number
          total_spent?: number
          total_visits?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "customer_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      discount_authorizations: {
        Row: {
          consumed_at: string | null
          consumed_order_id: string | null
          created_at: string
          expires_at: string
          id: string
          manager_profile_id: string
          scope: string
        }
        ComputedFields: never
        Insert: {
          consumed_at?: string | null
          consumed_order_id?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          manager_profile_id: string
          scope?: string
        }
        Update: {
          consumed_at?: string | null
          consumed_order_id?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          manager_profile_id?: string
          scope?: string
        }
        Relationships: [
          {
            foreignKeyName: "discount_authorizations_manager_profile_id_fkey"
            columns: ["manager_profile_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      discount_templates: {
        Row: {
          cashier_max_percentage: number | null
          created_at: string
          deleted_at: string | null
          id: string
          is_active: boolean
          name: string
          requires_pin: boolean
          type: Database["public"]["Enums"]["discount_template_type"]
          updated_at: string
          value: number
        }
        ComputedFields: never
        Insert: {
          cashier_max_percentage?: number | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name: string
          requires_pin?: boolean
          type: Database["public"]["Enums"]["discount_template_type"]
          updated_at?: string
          value: number
        }
        Update: {
          cashier_max_percentage?: number | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name?: string
          requires_pin?: boolean
          type?: Database["public"]["Enums"]["discount_template_type"]
          updated_at?: string
          value?: number
        }
        Relationships: []
      }
      display_day_closing_items: {
        Row: {
          closing_id: string
          count_mode: Database["public"]["Enums"]["display_count_mode"] | null
          day_end_rule:
            | Database["public"]["Enums"]["display_day_end_rule"]
            | null
          expected_qty: number
          id: string
          product_id: string
          reference_basis: string
          remaining_qty: number
          transfer_qty: number
          waste_declaration_id: string | null
          waste_qty: number
          waste_reason: string | null
          waste_reason_code: Database["public"]["Enums"]["waste_reason"] | null
        }
        ComputedFields: never
        Insert: {
          closing_id: string
          count_mode?: Database["public"]["Enums"]["display_count_mode"] | null
          day_end_rule?:
            | Database["public"]["Enums"]["display_day_end_rule"]
            | null
          expected_qty: number
          id?: string
          product_id: string
          reference_basis: string
          remaining_qty: number
          transfer_qty?: number
          waste_declaration_id?: string | null
          waste_qty: number
          waste_reason?: string | null
          waste_reason_code?: Database["public"]["Enums"]["waste_reason"] | null
        }
        Update: {
          closing_id?: string
          count_mode?: Database["public"]["Enums"]["display_count_mode"] | null
          day_end_rule?:
            | Database["public"]["Enums"]["display_day_end_rule"]
            | null
          expected_qty?: number
          id?: string
          product_id?: string
          reference_basis?: string
          remaining_qty?: number
          transfer_qty?: number
          waste_declaration_id?: string | null
          waste_qty?: number
          waste_reason?: string | null
          waste_reason_code?: Database["public"]["Enums"]["waste_reason"] | null
        }
        Relationships: [
          {
            foreignKeyName: "display_day_closing_items_closing_id_fkey"
            columns: ["closing_id"]
            isOneToOne: false
            referencedRelation: "display_day_closings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "display_day_closing_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "display_day_closing_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "display_day_closing_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "display_day_closing_items_waste_declaration_id_fkey"
            columns: ["waste_declaration_id"]
            isOneToOne: false
            referencedRelation: "stock_declarations"
            referencedColumns: ["id"]
          },
        ]
      }
      display_day_closings: {
        Row: {
          business_day: string
          correction_reason: string | null
          id: string
          idempotency_key: string
          recorded_at: string
          recorded_by: string
          request: NonNullable<Json>
          revision: number
          supersedes_id: string | null
        }
        ComputedFields: never
        Insert: {
          business_day: string
          correction_reason?: string | null
          id?: string
          idempotency_key: string
          recorded_at?: string
          recorded_by: string
          request: NonNullable<Json>
          revision: number
          supersedes_id?: string | null
        }
        Update: {
          business_day?: string
          correction_reason?: string | null
          id?: string
          idempotency_key?: string
          recorded_at?: string
          recorded_by?: string
          request?: NonNullable<Json>
          revision?: number
          supersedes_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "display_day_closings_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "display_day_closings_supersedes_id_fkey"
            columns: ["supersedes_id"]
            isOneToOne: false
            referencedRelation: "display_day_closings"
            referencedColumns: ["id"]
          },
        ]
      }
      display_day_count_remarks: {
        Row: {
          closing_id: string
          declaration_id: string
          id: string
          idempotency_key: string
          missing_qty: number
          note: string
          product_id: string
          recorded_at: string
          recorded_by: string
          request: NonNullable<Json>
          waste_reason: Database["public"]["Enums"]["waste_reason"]
        }
        ComputedFields: never
        Insert: {
          closing_id: string
          declaration_id: string
          id?: string
          idempotency_key: string
          missing_qty: number
          note: string
          product_id: string
          recorded_at?: string
          recorded_by: string
          request: NonNullable<Json>
          waste_reason: Database["public"]["Enums"]["waste_reason"]
        }
        Update: {
          closing_id?: string
          declaration_id?: string
          id?: string
          idempotency_key?: string
          missing_qty?: number
          note?: string
          product_id?: string
          recorded_at?: string
          recorded_by?: string
          request?: NonNullable<Json>
          waste_reason?: Database["public"]["Enums"]["waste_reason"]
        }
        Relationships: [
          {
            foreignKeyName: "display_day_count_remarks_closing_id_fkey"
            columns: ["closing_id"]
            isOneToOne: false
            referencedRelation: "display_day_closings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "display_day_count_remarks_declaration_id_fkey"
            columns: ["declaration_id"]
            isOneToOne: false
            referencedRelation: "stock_declarations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "display_day_count_remarks_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "display_day_count_remarks_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "display_day_count_remarks_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "display_day_count_remarks_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      display_delight_reserve: {
        Row: {
          business_day: string
          created_at: string
          id: string
          product_id: string
          quantity_expired: number
          quantity_in: number
          quantity_sold: number
          source_closing_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_day: string
          created_at?: string
          id?: string
          product_id: string
          quantity_expired?: number
          quantity_in?: number
          quantity_sold?: number
          source_closing_id?: string | null
          updated_at?: string
        }
        Update: {
          business_day?: string
          created_at?: string
          id?: string
          product_id?: string
          quantity_expired?: number
          quantity_in?: number
          quantity_sold?: number
          source_closing_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "display_delight_reserve_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "display_delight_reserve_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "display_delight_reserve_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "display_delight_reserve_source_closing_id_fkey"
            columns: ["source_closing_id"]
            isOneToOne: false
            referencedRelation: "display_day_closings"
            referencedColumns: ["id"]
          },
        ]
      }
      display_movements: {
        Row: {
          created_at: string
          created_by: string
          id: string
          idempotency_key: string | null
          movement_type: Database["public"]["Enums"]["display_movement_type"]
          product_id: string
          quantity: number
          reason: string | null
          reference_id: string | null
          reference_type: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          idempotency_key?: string | null
          movement_type: Database["public"]["Enums"]["display_movement_type"]
          product_id: string
          quantity: number
          reason?: string | null
          reference_id?: string | null
          reference_type?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          idempotency_key?: string | null
          movement_type?: Database["public"]["Enums"]["display_movement_type"]
          product_id?: string
          quantity?: number
          reason?: string | null
          reference_id?: string | null
          reference_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "display_movements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "display_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "display_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "display_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      display_screens: {
        Row: {
          code: string
          created_at: string
          deleted_at: string | null
          id: string
          is_active: boolean
          last_seen_at: string | null
          location: string | null
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          last_seen_at?: string | null
          location?: string | null
          name: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          last_seen_at?: string | null
          location?: string | null
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      display_stock: {
        Row: {
          product_id: string
          quantity: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          product_id: string
          quantity?: number
          updated_at?: string
        }
        Update: {
          product_id?: string
          quantity?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "display_stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "display_stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "display_stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      edge_function_rate_limits: {
        Row: {
          bucket_key: string
          function_name: string
          id: number
          ip_address: string
          request_count: number
          window_end: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          bucket_key: string
          function_name: string
          id?: number
          ip_address: string
          request_count?: number
          window_end: string
          window_start?: string
        }
        Update: {
          bucket_key?: string
          function_name?: string
          id?: number
          ip_address?: string
          request_count?: number
          window_end?: string
          window_start?: string
        }
        Relationships: []
      }
      email_templates: {
        Row: {
          body_html: string
          body_text: string
          code: string
          created_at: string
          id: string
          is_active: boolean
          subject: string
          updated_at: string
          variables: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          body_html: string
          body_text: string
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          subject: string
          updated_at?: string
          variables?: NonNullable<Json>
        }
        Update: {
          body_html?: string
          body_text?: string
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          subject?: string
          updated_at?: string
          variables?: NonNullable<Json>
        }
        Relationships: []
      }
      expense_approval_thresholds: {
        Row: {
          amount_max: number
          amount_min: number
          category_id: string | null
          created_at: string
          id: string
          steps: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_max: number
          amount_min?: number
          category_id?: string | null
          created_at?: string
          id?: string
          steps: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          amount_max?: number
          amount_min?: number
          category_id?: string | null
          created_at?: string
          id?: string
          steps?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_approval_thresholds_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_approvals: {
        Row: {
          approved_at: string
          approver_user_id: string
          expense_id: string
          id: string
          step: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string
          approver_user_id: string
          expense_id: string
          id?: string
          step: number
        }
        Update: {
          approved_at?: string
          approver_user_id?: string
          expense_id?: string
          id?: string
          step?: number
        }
        Relationships: [
          {
            foreignKeyName: "expense_approvals_approver_user_id_fkey"
            columns: ["approver_user_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expense_approvals_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: false
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_categories: {
        Row: {
          account_id: string
          code: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          code: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          account_id?: string
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_categories_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_creation_results: {
        Row: {
          actor_id: string
          created_at: string
          expense_id: string
          idempotency_key: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          expense_id: string
          idempotency_key: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          expense_id?: string
          idempotency_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_creation_results_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expense_creation_results_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: true
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_receipt_results: {
        Row: {
          actor_id: string
          created_at: string
          expense_id: string
          idempotency_key: string
          request_payload: NonNullable<Json>
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          expense_id: string
          idempotency_key: string
          request_payload: NonNullable<Json>
          result: NonNullable<Json>
        }
        Update: {
          actor_id?: string
          created_at?: string
          expense_id?: string
          idempotency_key?: string
          request_payload?: NonNullable<Json>
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "expense_receipt_results_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expense_receipt_results_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: false
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_term_labels: {
        Row: {
          label: string
          label_key: string
          term_id: string
        }
        ComputedFields: never
        Insert: {
          label: string
          label_key: string
          term_id: string
        }
        Update: {
          label?: string
          label_key?: string
          term_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_term_labels_term_id_fkey"
            columns: ["term_id"]
            isOneToOne: false
            referencedRelation: "expense_terms"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_terms: {
        Row: {
          category_id: string
          code: string
          created_at: string
          id: string
          is_active: boolean
          name: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
        }
        Update: {
          category_id?: string
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_terms_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          amount: number
          approval_notes: string | null
          approved_at: string | null
          approved_by: string | null
          asset_name: string | null
          asset_quantity: number | null
          asset_tax_group:
            | Database["public"]["Enums"]["fixed_asset_tax_group"]
            | null
          asset_type: Database["public"]["Enums"]["fixed_asset_type"] | null
          auto_approved: boolean
          category_id: string
          created_at: string
          created_by: string | null
          current_approval_step: number
          deleted_at: string | null
          description: string
          expense_date: string
          expense_number: string
          expense_term_id: string | null
          id: string
          idempotency_key: string | null
          invoice_exempt: boolean
          is_historical_import: boolean
          je_id: string | null
          paid_at: string | null
          paid_by: string | null
          payment_je_id: string | null
          payment_method: string
          receipt_url: string | null
          rejected_at: string | null
          rejected_reason: string | null
          remarks: string | null
          required_approval_steps_snapshot: Json | null
          status: string
          submitted_at: string | null
          submitted_by: string | null
          updated_at: string
          vat_amount: number
          vendor_name: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          approval_notes?: string | null
          approved_at?: string | null
          approved_by?: string | null
          asset_name?: string | null
          asset_quantity?: number | null
          asset_tax_group?:
            | Database["public"]["Enums"]["fixed_asset_tax_group"]
            | null
          asset_type?: Database["public"]["Enums"]["fixed_asset_type"] | null
          auto_approved?: boolean
          category_id: string
          created_at?: string
          created_by?: string | null
          current_approval_step?: number
          deleted_at?: string | null
          description: string
          expense_date?: string
          expense_number: string
          expense_term_id?: string | null
          id?: string
          idempotency_key?: string | null
          invoice_exempt?: boolean
          is_historical_import?: boolean
          je_id?: string | null
          paid_at?: string | null
          paid_by?: string | null
          payment_je_id?: string | null
          payment_method: string
          receipt_url?: string | null
          rejected_at?: string | null
          rejected_reason?: string | null
          remarks?: string | null
          required_approval_steps_snapshot?: Json | null
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
          updated_at?: string
          vat_amount?: number
          vendor_name?: string | null
        }
        Update: {
          amount?: number
          approval_notes?: string | null
          approved_at?: string | null
          approved_by?: string | null
          asset_name?: string | null
          asset_quantity?: number | null
          asset_tax_group?:
            | Database["public"]["Enums"]["fixed_asset_tax_group"]
            | null
          asset_type?: Database["public"]["Enums"]["fixed_asset_type"] | null
          auto_approved?: boolean
          category_id?: string
          created_at?: string
          created_by?: string | null
          current_approval_step?: number
          deleted_at?: string | null
          description?: string
          expense_date?: string
          expense_number?: string
          expense_term_id?: string | null
          id?: string
          idempotency_key?: string | null
          invoice_exempt?: boolean
          is_historical_import?: boolean
          je_id?: string | null
          paid_at?: string | null
          paid_by?: string | null
          payment_je_id?: string | null
          payment_method?: string
          receipt_url?: string | null
          rejected_at?: string | null
          rejected_reason?: string | null
          remarks?: string | null
          required_approval_steps_snapshot?: Json | null
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
          updated_at?: string
          vat_amount?: number
          vendor_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_expense_term_id_fkey"
            columns: ["expense_term_id"]
            isOneToOne: false
            referencedRelation: "expense_terms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_je_id_fkey"
            columns: ["je_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_paid_by_fkey"
            columns: ["paid_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_payment_je_id_fkey"
            columns: ["payment_je_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      fiscal_periods: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          created_at: string
          id: string
          lock_reason: string | null
          locked_at: string | null
          locked_by: string | null
          notes: string | null
          period_end: string
          period_start: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          id?: string
          lock_reason?: string | null
          locked_at?: string | null
          locked_by?: string | null
          notes?: string | null
          period_end: string
          period_start: string
          status?: string
          updated_at?: string
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          created_at?: string
          id?: string
          lock_reason?: string | null
          locked_at?: string | null
          locked_by?: string | null
          notes?: string | null
          period_end?: string
          period_start?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fiscal_periods_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fiscal_periods_locked_by_fkey"
            columns: ["locked_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      fixed_asset_depreciations: {
        Row: {
          amount: number
          asset_id: string
          attempts: number
          created_at: string
          entry_date: string
          id: string
          journal_entry_id: string | null
          month_index: number
          period_month: string
          refused_reason: string | null
          status: Database["public"]["Enums"]["fixed_asset_depreciation_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          asset_id: string
          attempts?: number
          created_at?: string
          entry_date: string
          id?: string
          journal_entry_id?: string | null
          month_index: number
          period_month: string
          refused_reason?: string | null
          status: Database["public"]["Enums"]["fixed_asset_depreciation_status"]
          updated_at?: string
        }
        Update: {
          amount?: number
          asset_id?: string
          attempts?: number
          created_at?: string
          entry_date?: string
          id?: string
          journal_entry_id?: string | null
          month_index?: number
          period_month?: string
          refused_reason?: string | null
          status?: Database["public"]["Enums"]["fixed_asset_depreciation_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fixed_asset_depreciations_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "fixed_assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fixed_asset_depreciations_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      fixed_assets: {
        Row: {
          asset_account_id: string
          asset_number: string
          asset_type: Database["public"]["Enums"]["fixed_asset_type"]
          cost: number
          created_at: string
          created_by: string | null
          depreciation_start_month: string
          disposal_je_id: string | null
          disposal_notes: string | null
          disposal_price: number | null
          disposal_proceeds_account_id: string | null
          disposal_reason:
            | Database["public"]["Enums"]["fixed_asset_disposal_reason"]
            | null
          disposed_at: string | null
          disposed_by: string | null
          expense_id: string | null
          expense_unit_index: number | null
          id: string
          idempotency_key: string | null
          in_service_date: string
          monthly_depreciation: number
          name: string
          opening_accumulated: number
          opening_accumulated_as_of: string | null
          origin: Database["public"]["Enums"]["fixed_asset_origin"]
          status: Database["public"]["Enums"]["fixed_asset_status"]
          tax_group: Database["public"]["Enums"]["fixed_asset_tax_group"]
          updated_at: string
          useful_life_months: number
        }
        ComputedFields: never
        Insert: {
          asset_account_id: string
          asset_number: string
          asset_type: Database["public"]["Enums"]["fixed_asset_type"]
          cost: number
          created_at?: string
          created_by?: string | null
          depreciation_start_month: string
          disposal_je_id?: string | null
          disposal_notes?: string | null
          disposal_price?: number | null
          disposal_proceeds_account_id?: string | null
          disposal_reason?:
            | Database["public"]["Enums"]["fixed_asset_disposal_reason"]
            | null
          disposed_at?: string | null
          disposed_by?: string | null
          expense_id?: string | null
          expense_unit_index?: number | null
          id?: string
          idempotency_key?: string | null
          in_service_date: string
          monthly_depreciation: number
          name: string
          opening_accumulated?: number
          opening_accumulated_as_of?: string | null
          origin: Database["public"]["Enums"]["fixed_asset_origin"]
          status?: Database["public"]["Enums"]["fixed_asset_status"]
          tax_group: Database["public"]["Enums"]["fixed_asset_tax_group"]
          updated_at?: string
          useful_life_months: number
        }
        Update: {
          asset_account_id?: string
          asset_number?: string
          asset_type?: Database["public"]["Enums"]["fixed_asset_type"]
          cost?: number
          created_at?: string
          created_by?: string | null
          depreciation_start_month?: string
          disposal_je_id?: string | null
          disposal_notes?: string | null
          disposal_price?: number | null
          disposal_proceeds_account_id?: string | null
          disposal_reason?:
            | Database["public"]["Enums"]["fixed_asset_disposal_reason"]
            | null
          disposed_at?: string | null
          disposed_by?: string | null
          expense_id?: string | null
          expense_unit_index?: number | null
          id?: string
          idempotency_key?: string | null
          in_service_date?: string
          monthly_depreciation?: number
          name?: string
          opening_accumulated?: number
          opening_accumulated_as_of?: string | null
          origin?: Database["public"]["Enums"]["fixed_asset_origin"]
          status?: Database["public"]["Enums"]["fixed_asset_status"]
          tax_group?: Database["public"]["Enums"]["fixed_asset_tax_group"]
          updated_at?: string
          useful_life_months?: number
        }
        Relationships: [
          {
            foreignKeyName: "fixed_assets_asset_account_id_fkey"
            columns: ["asset_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fixed_assets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fixed_assets_disposal_je_id_fkey"
            columns: ["disposal_je_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fixed_assets_disposal_proceeds_account_id_fkey"
            columns: ["disposal_proceeds_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fixed_assets_disposed_by_fkey"
            columns: ["disposed_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fixed_assets_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: false
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
        ]
      }
      goods_receipt_notes: {
        Row: {
          cancel_idempotency_key: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string
          grn_number: string
          id: string
          idempotency_key: string | null
          metadata: NonNullable<Json>
          notes: string | null
          payment_terms: string
          po_id: string
          received_by: string | null
          received_date: string
          subtotal: number
          total: number
          vat_amount: number
        }
        ComputedFields: never
        Insert: {
          cancel_idempotency_key?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          grn_number: string
          id?: string
          idempotency_key?: string | null
          metadata?: NonNullable<Json>
          notes?: string | null
          payment_terms?: string
          po_id: string
          received_by?: string | null
          received_date?: string
          subtotal: number
          total: number
          vat_amount: number
        }
        Update: {
          cancel_idempotency_key?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          grn_number?: string
          id?: string
          idempotency_key?: string | null
          metadata?: NonNullable<Json>
          notes?: string | null
          payment_terms?: string
          po_id?: string
          received_by?: string | null
          received_date?: string
          subtotal?: number
          total?: number
          vat_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "goods_receipt_notes_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipt_notes_po_id_fkey"
            columns: ["po_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goods_receipt_notes_received_by_fkey"
            columns: ["received_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      held_order_idempotency_keys: {
        Row: {
          client_uuid: string
          created_at: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          client_uuid: string
          created_at?: string
          order_id: string
        }
        Update: {
          client_uuid?: string
          created_at?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "held_order_idempotency_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "held_order_idempotency_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      historical_import_allocations: {
        Row: {
          amount: number
          document_id: string
          journal_entry_id: string
          native_payment_id: string
          payment_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          document_id: string
          journal_entry_id: string
          native_payment_id: string
          payment_id: string
        }
        Update: {
          amount?: number
          document_id?: string
          journal_entry_id?: string
          native_payment_id?: string
          payment_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "historical_import_allocations_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "historical_import_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historical_import_allocations_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historical_import_allocations_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "historical_import_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      historical_import_documents: {
        Row: {
          account_id: string
          counterparty_id: string | null
          created_at: string
          document_date: string
          effective_at: string
          entity_id: string
          id: string
          kind: string
          receipt_date: string | null
          run_id: string
          source_hash: string
          source_payload: NonNullable<Json>
          source_reference: string
          source_system: string
          time_precision: string
          total_amount: number
        }
        ComputedFields: never
        Insert: {
          account_id: string
          counterparty_id?: string | null
          created_at?: string
          document_date: string
          effective_at: string
          entity_id: string
          id?: string
          kind: string
          receipt_date?: string | null
          run_id: string
          source_hash: string
          source_payload: NonNullable<Json>
          source_reference: string
          source_system: string
          time_precision: string
          total_amount: number
        }
        Update: {
          account_id?: string
          counterparty_id?: string | null
          created_at?: string
          document_date?: string
          effective_at?: string
          entity_id?: string
          id?: string
          kind?: string
          receipt_date?: string | null
          run_id?: string
          source_hash?: string
          source_payload?: NonNullable<Json>
          source_reference?: string
          source_system?: string
          time_precision?: string
          total_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "historical_import_documents_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historical_import_documents_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "historical_import_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      historical_import_payments: {
        Row: {
          amount: number
          created_at: string
          effective_at: string
          id: string
          kind: string
          method: Database["public"]["Enums"]["payment_method"]
          payment_date: string
          run_id: string
          source_hash: string
          source_payload: NonNullable<Json>
          source_reference: string
          source_system: string
          time_precision: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          effective_at: string
          id?: string
          kind: string
          method: Database["public"]["Enums"]["payment_method"]
          payment_date: string
          run_id: string
          source_hash: string
          source_payload: NonNullable<Json>
          source_reference: string
          source_system: string
          time_precision: string
        }
        Update: {
          amount?: number
          created_at?: string
          effective_at?: string
          id?: string
          kind?: string
          method?: Database["public"]["Enums"]["payment_method"]
          payment_date?: string
          run_id?: string
          source_hash?: string
          source_payload?: NonNullable<Json>
          source_reference?: string
          source_system?: string
          time_precision?: string
        }
        Relationships: [
          {
            foreignKeyName: "historical_import_payments_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "historical_import_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      historical_import_runs: {
        Row: {
          actor_id: string
          backend_pid: number
          batch_reference: string
          client_key: string
          created_at: string
          id: string
          kind: string
          payload_hash: string
          preview_hash: string
          result: Json | null
          source_system: string
          status: string
          transaction_id: number
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          backend_pid?: number
          batch_reference: string
          client_key: string
          created_at?: string
          id?: string
          kind: string
          payload_hash: string
          preview_hash: string
          result?: Json | null
          source_system: string
          status: string
          transaction_id?: number
        }
        Update: {
          actor_id?: string
          backend_pid?: number
          batch_reference?: string
          client_key?: string
          created_at?: string
          id?: string
          kind?: string
          payload_hash?: string
          preview_hash?: string
          result?: Json | null
          source_system?: string
          status?: string
          transaction_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "historical_import_runs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      historical_import_stock_effects: {
        Row: {
          acquisition_amount: number | null
          consumed: boolean
          display_movement_id: string | null
          document_id: string
          effective_at: string
          effective_date: string
          id: string
          movement_id: string | null
          movement_type: Database["public"]["Enums"]["movement_type"]
          product_id: string
          quantity: number
          reference_id: string
          reference_type: string
          run_id: string
          source_line_reference: string | null
          time_precision: string
          unit: string
          unit_cost: number | null
          unit_cost_representation_delta: number | null
        }
        ComputedFields: never
        Insert: {
          acquisition_amount?: number | null
          consumed?: boolean
          display_movement_id?: string | null
          document_id: string
          effective_at: string
          effective_date: string
          id?: string
          movement_id?: string | null
          movement_type: Database["public"]["Enums"]["movement_type"]
          product_id: string
          quantity: number
          reference_id: string
          reference_type: string
          run_id: string
          source_line_reference?: string | null
          time_precision: string
          unit: string
          unit_cost?: number | null
          unit_cost_representation_delta?: number | null
        }
        Update: {
          acquisition_amount?: number | null
          consumed?: boolean
          display_movement_id?: string | null
          document_id?: string
          effective_at?: string
          effective_date?: string
          id?: string
          movement_id?: string | null
          movement_type?: Database["public"]["Enums"]["movement_type"]
          product_id?: string
          quantity?: number
          reference_id?: string
          reference_type?: string
          run_id?: string
          source_line_reference?: string | null
          time_precision?: string
          unit?: string
          unit_cost?: number | null
          unit_cost_representation_delta?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "historical_import_stock_effects_display_movement_id_fkey"
            columns: ["display_movement_id"]
            isOneToOne: true
            referencedRelation: "display_movements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historical_import_stock_effects_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "historical_import_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historical_import_stock_effects_movement_id_fkey"
            columns: ["movement_id"]
            isOneToOne: true
            referencedRelation: "stock_movements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historical_import_stock_effects_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "historical_import_stock_effects_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historical_import_stock_effects_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "historical_import_stock_effects_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "historical_import_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      holidays: {
        Row: {
          created_at: string
          date: string
          deleted_at: string | null
          id: string
          is_recurring: boolean
          name: string
          notes: string | null
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date: string
          deleted_at?: string | null
          id?: string
          is_recurring?: boolean
          name: string
          notes?: string | null
          type: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          date?: string
          deleted_at?: string | null
          id?: string
          is_recurring?: boolean
          name?: string
          notes?: string | null
          type?: string
          updated_at?: string
        }
        Relationships: []
      }
      import_master_data_idempotency_keys: {
        Row: {
          created_at: string
          created_by: string | null
          entity: string
          key: string
          report: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          entity: string
          key: string
          report: NonNullable<Json>
        }
        Update: {
          created_at?: string
          created_by?: string | null
          entity?: string
          key?: string
          report?: NonNullable<Json>
        }
        Relationships: []
      }
      inventory_count_items: {
        Row: {
          count_id: string
          counted_by: string | null
          counted_qty: number | null
          created_at: string
          expected_qty: number
          id: string
          movement_id: string | null
          notes: string | null
          product_id: string
          unit: string
          updated_at: string
          variance: number | null
        }
        ComputedFields: never
        Insert: {
          count_id: string
          counted_by?: string | null
          counted_qty?: number | null
          created_at?: string
          expected_qty?: number
          id?: string
          movement_id?: string | null
          notes?: string | null
          product_id: string
          unit: string
          updated_at?: string
          variance?: never
        }
        Update: {
          count_id?: string
          counted_by?: string | null
          counted_qty?: number | null
          created_at?: string
          expected_qty?: number
          id?: string
          movement_id?: string | null
          notes?: string | null
          product_id?: string
          unit?: string
          updated_at?: string
          variance?: never
        }
        Relationships: [
          {
            foreignKeyName: "inventory_count_items_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "inventory_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_count_items_counted_by_fkey"
            columns: ["counted_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_count_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "inventory_count_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_count_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      inventory_counts: {
        Row: {
          business_day: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          count_number: string
          created_at: string
          created_by: string
          finalized_at: string | null
          finalized_by: string | null
          id: string
          idempotency_key: string | null
          metadata: NonNullable<Json>
          notes: string | null
          section_id: string | null
          started_at: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_day?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          count_number: string
          created_at?: string
          created_by: string
          finalized_at?: string | null
          finalized_by?: string | null
          id?: string
          idempotency_key?: string | null
          metadata?: NonNullable<Json>
          notes?: string | null
          section_id?: string | null
          started_at?: string
          status?: string
          updated_at?: string
        }
        Update: {
          business_day?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          count_number?: string
          created_at?: string
          created_by?: string
          finalized_at?: string | null
          finalized_by?: string | null
          id?: string
          idempotency_key?: string | null
          metadata?: NonNullable<Json>
          notes?: string | null
          section_id?: string | null
          started_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_counts_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_counts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_counts_finalized_by_fkey"
            columns: ["finalized_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_counts_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_print_templates: {
        Row: {
          business_name: string
          contact_text: string
          density: Database["public"]["Enums"]["invoice_print_density"]
          footer_message: string
          heading: string
          id: boolean
          margin_bottom_mm: number
          margin_left_mm: number
          margin_right_mm: number
          margin_top_mm: number
          offset_x_mm: number
          offset_y_mm: number
          paper_height_mm: number
          paper_width_mm: number
          payment_instructions: string
          revision: number
          show_contact: boolean
          show_due_date: boolean
          show_logo: boolean
          show_unit_prices: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          business_name?: string
          contact_text?: string
          density?: Database["public"]["Enums"]["invoice_print_density"]
          footer_message?: string
          heading?: string
          id?: boolean
          margin_bottom_mm?: number
          margin_left_mm?: number
          margin_right_mm?: number
          margin_top_mm?: number
          offset_x_mm?: number
          offset_y_mm?: number
          paper_height_mm?: number
          paper_width_mm?: number
          payment_instructions?: string
          revision?: number
          show_contact?: boolean
          show_due_date?: boolean
          show_logo?: boolean
          show_unit_prices?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          business_name?: string
          contact_text?: string
          density?: Database["public"]["Enums"]["invoice_print_density"]
          footer_message?: string
          heading?: string
          id?: boolean
          margin_bottom_mm?: number
          margin_left_mm?: number
          margin_right_mm?: number
          margin_top_mm?: number
          offset_x_mm?: number
          offset_y_mm?: number
          paper_height_mm?: number
          paper_width_mm?: number
          payment_instructions?: string
          revision?: number
          show_contact?: boolean
          show_due_date?: boolean
          show_logo?: boolean
          show_unit_prices?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoice_print_templates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_sequences: {
        Row: {
          last_number: number
          year: number
        }
        ComputedFields: never
        Insert: {
          last_number?: number
          year: number
        }
        Update: {
          last_number?: number
          year?: number
        }
        Relationships: []
      }
      journal_entries: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          entry_date: string
          entry_number: string
          id: string
          metadata: NonNullable<Json>
          reference_id: string | null
          reference_type: string | null
          status: string
          total_credit: number
          total_debit: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          entry_date: string
          entry_number: string
          id?: string
          metadata?: NonNullable<Json>
          reference_id?: string | null
          reference_type?: string | null
          status?: string
          total_credit?: number
          total_debit?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          entry_date?: string
          entry_number?: string
          id?: string
          metadata?: NonNullable<Json>
          reference_id?: string | null
          reference_type?: string | null
          status?: string
          total_credit?: number
          total_debit?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "journal_entries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      journal_entry_lines: {
        Row: {
          account_id: string
          created_at: string
          credit: number
          debit: number
          description: string | null
          id: string
          journal_entry_id: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          created_at?: string
          credit?: number
          debit?: number
          description?: string | null
          id?: string
          journal_entry_id: string
        }
        Update: {
          account_id?: string
          created_at?: string
          credit?: number
          debit?: number
          description?: string | null
          id?: string
          journal_entry_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "journal_entry_lines_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journal_entry_lines_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      journal_entry_sequences: {
        Row: {
          created_at: string
          date: string
          last_number: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date: string
          last_number?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          date?: string
          last_number?: number
          updated_at?: string
        }
        Relationships: []
      }
      kiosk_devices: {
        Row: {
          created_at: string
          created_by: string
          id: string
          label: string
          paired_at: string | null
          pairing_expires_at: string
          pairing_hash: string
          revoked_at: string | null
          secret_hash: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          label: string
          paired_at?: string | null
          pairing_expires_at: string
          pairing_hash: string
          revoked_at?: string | null
          secret_hash?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          label?: string
          paired_at?: string | null
          pairing_expires_at?: string
          pairing_hash?: string
          revoked_at?: string | null
          secret_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "kiosk_devices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      kiosk_jwt_signing_keys: {
        Row: {
          created_by: string | null
          id: string
          is_active: boolean
          key_id: string
          notes: string | null
          rotated_in_at: string
          rotated_out_at: string | null
          scope: string
        }
        ComputedFields: never
        Insert: {
          created_by?: string | null
          id?: string
          is_active?: boolean
          key_id: string
          notes?: string | null
          rotated_in_at?: string
          rotated_out_at?: string | null
          scope: string
        }
        Update: {
          created_by?: string | null
          id?: string
          is_active?: boolean
          key_id?: string
          notes?: string | null
          rotated_in_at?: string
          rotated_out_at?: string | null
          scope?: string
        }
        Relationships: [
          {
            foreignKeyName: "kiosk_jwt_signing_keys_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      kitchen_submissions: {
        Row: {
          created_at: string
          id: string
          request: NonNullable<Json>
          response: Json | null
          section_id: string
          transaction_id: number
          user_profile_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
          request: NonNullable<Json>
          response?: Json | null
          section_id: string
          transaction_id?: number
          user_profile_id: string
        }
        Update: {
          created_at?: string
          id?: string
          request?: NonNullable<Json>
          response?: Json | null
          section_id?: string
          transaction_id?: number
          user_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "kitchen_submissions_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kitchen_submissions_user_profile_id_fkey"
            columns: ["user_profile_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      kitchen_user_sections: {
        Row: {
          section_id: string
          user_profile_id: string
        }
        ComputedFields: never
        Insert: {
          section_id: string
          user_profile_id: string
        }
        Update: {
          section_id?: string
          user_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "kitchen_user_sections_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kitchen_user_sections_user_profile_id_fkey"
            columns: ["user_profile_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      lan_device_credentials: {
        Row: {
          created_by: string
          device_id: string
          paired_at: string | null
          pairing_expires_at: string | null
          pairing_hash: string | null
          permissions: string[]
          revoked_at: string | null
          secret_hash: string | null
        }
        ComputedFields: never
        Insert: {
          created_by: string
          device_id: string
          paired_at?: string | null
          pairing_expires_at?: string | null
          pairing_hash?: string | null
          permissions?: string[]
          revoked_at?: string | null
          secret_hash?: string | null
        }
        Update: {
          created_by?: string
          device_id?: string
          paired_at?: string | null
          pairing_expires_at?: string | null
          pairing_hash?: string | null
          permissions?: string[]
          revoked_at?: string | null
          secret_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lan_device_credentials_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lan_device_credentials_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: true
            referencedRelation: "lan_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      lan_devices: {
        Row: {
          capabilities: NonNullable<Json>
          code: string
          created_at: string
          deleted_at: string | null
          device_type: string
          id: string
          ip_address: unknown
          is_active: boolean
          last_heartbeat_at: string | null
          location: string | null
          name: string
          port: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          capabilities?: NonNullable<Json>
          code: string
          created_at?: string
          deleted_at?: string | null
          device_type: string
          id?: string
          ip_address?: unknown
          is_active?: boolean
          last_heartbeat_at?: string | null
          location?: string | null
          name: string
          port?: number | null
          updated_at?: string
        }
        Update: {
          capabilities?: NonNullable<Json>
          code?: string
          created_at?: string
          deleted_at?: string | null
          device_type?: string
          id?: string
          ip_address?: unknown
          is_active?: boolean
          last_heartbeat_at?: string | null
          location?: string | null
          name?: string
          port?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      loyalty_operation_results: {
        Row: {
          actor_id: string
          created_at: string
          customer_id: string
          idempotency_key: string
          operation: string
          payload: NonNullable<Json>
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          customer_id: string
          idempotency_key: string
          operation: string
          payload: NonNullable<Json>
          result: NonNullable<Json>
        }
        Update: {
          actor_id?: string
          created_at?: string
          customer_id?: string
          idempotency_key?: string
          operation?: string
          payload?: NonNullable<Json>
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_operation_results_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_operation_results_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_transactions: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string
          description: string
          id: string
          order_amount: number | null
          order_id: string | null
          points: number
          points_balance_after: number
          transaction_type: Database["public"]["Enums"]["loyalty_txn_type"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id: string
          description: string
          id?: string
          order_amount?: number | null
          order_id?: string | null
          points: number
          points_balance_after: number
          transaction_type: Database["public"]["Enums"]["loyalty_txn_type"]
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string
          description?: string
          id?: string
          order_amount?: number | null
          order_id?: string | null
          points?: number
          points_balance_after?: number
          transaction_type?: Database["public"]["Enums"]["loyalty_txn_type"]
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_transactions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_transactions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_transactions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_transactions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      margin_alerts: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          computed_at: string
          cost_per_unit: number
          created_at: string
          delta_pct: number
          expected_margin_pct: number
          id: string
          notes: string | null
          product_id: string
          selling_price: number
          target_margin_pct: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          computed_at?: string
          cost_per_unit: number
          created_at?: string
          delta_pct: number
          expected_margin_pct: number
          id?: string
          notes?: string | null
          product_id: string
          selling_price: number
          target_margin_pct: number
          updated_at?: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          computed_at?: string
          cost_per_unit?: number
          created_at?: string
          delta_pct?: number
          expected_margin_pct?: number
          id?: string
          notes?: string | null
          product_id?: string
          selling_price?: number
          target_margin_pct?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "margin_alerts_acknowledged_by_fkey"
            columns: ["acknowledged_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "margin_alerts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "margin_alerts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "margin_alerts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      notification_outbox: {
        Row: {
          body: string
          channel: string
          created_at: string
          error_message: string | null
          id: string
          idempotency_key: string | null
          provider_message_id: string | null
          recipient: string
          retries: number
          scheduled_for: string
          sent_at: string | null
          status: string
          subject: string | null
          template_code: string
          variables: Json | null
        }
        ComputedFields: never
        Insert: {
          body: string
          channel: string
          created_at?: string
          error_message?: string | null
          id?: string
          idempotency_key?: string | null
          provider_message_id?: string | null
          recipient: string
          retries?: number
          scheduled_for?: string
          sent_at?: string | null
          status?: string
          subject?: string | null
          template_code: string
          variables?: Json | null
        }
        Update: {
          body?: string
          channel?: string
          created_at?: string
          error_message?: string | null
          id?: string
          idempotency_key?: string | null
          provider_message_id?: string | null
          recipient?: string
          retries?: number
          scheduled_for?: string
          sent_at?: string | null
          status?: string
          subject?: string | null
          template_code?: string
          variables?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_outbox_template_code_fkey"
            columns: ["template_code"]
            isOneToOne: false
            referencedRelation: "notification_templates"
            referencedColumns: ["code"]
          },
        ]
      }
      notification_templates: {
        Row: {
          body_template: string
          channel: string
          code: string
          created_at: string
          id: string
          is_active: boolean
          subject_template: string | null
          updated_at: string
          variables: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          body_template: string
          channel: string
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          subject_template?: string | null
          updated_at?: string
          variables?: NonNullable<Json>
        }
        Update: {
          body_template?: string
          channel?: string
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          subject_template?: string | null
          updated_at?: string
          variables?: NonNullable<Json>
        }
        Relationships: []
      }
      order_edit_idempotency_keys: {
        Row: {
          action: string
          created_at: string
          key: string
          order_id: string
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          key: string
          order_id: string
          result: NonNullable<Json>
        }
        Update: {
          action?: string
          created_at?: string
          key?: string
          order_id?: string
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "order_edit_idempotency_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_edit_idempotency_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      order_item_extras_idempotency_keys: {
        Row: {
          actor_id: string
          created_at: string
          idempotency_key: string
          order_id: string
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          idempotency_key: string
          order_id: string
          result: NonNullable<Json>
        }
        Update: {
          actor_id?: string
          created_at?: string
          idempotency_key?: string
          order_id?: string
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "order_item_extras_idempotency_keys_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_item_extras_idempotency_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_item_extras_idempotency_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      order_items: {
        Row: {
          bumped_at: string | null
          cancel_idempotency_key: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_reason: string | null
          client_line_id: string | null
          combo_components: Json | null
          created_at: string
          discount_amount: number
          discount_reason: string | null
          discount_type: string | null
          discount_value: number | null
          dispatch_station: string | null
          dispatch_stations: string[] | null
          id: string
          is_cancelled: boolean
          is_locked: boolean
          is_promo_gift: boolean
          kitchen_status: string
          line_total: number
          modifier_ingredients_deducted: Json | null
          modifiers: NonNullable<Json>
          modifiers_total: number
          name_snapshot: string
          order_id: string
          prep_started_at: string | null
          product_id: string
          promotion_id: string | null
          quantity: number
          ready_at: string | null
          sent_to_kitchen_at: string | null
          served_at: string | null
          served_by: string | null
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          bumped_at?: string | null
          cancel_idempotency_key?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_reason?: string | null
          client_line_id?: string | null
          combo_components?: Json | null
          created_at?: string
          discount_amount?: number
          discount_reason?: string | null
          discount_type?: string | null
          discount_value?: number | null
          dispatch_station?: string | null
          dispatch_stations?: string[] | null
          id?: string
          is_cancelled?: boolean
          is_locked?: boolean
          is_promo_gift?: boolean
          kitchen_status?: string
          line_total: number
          modifier_ingredients_deducted?: Json | null
          modifiers?: NonNullable<Json>
          modifiers_total?: number
          name_snapshot: string
          order_id: string
          prep_started_at?: string | null
          product_id: string
          promotion_id?: string | null
          quantity: number
          ready_at?: string | null
          sent_to_kitchen_at?: string | null
          served_at?: string | null
          served_by?: string | null
          unit_price: number
        }
        Update: {
          bumped_at?: string | null
          cancel_idempotency_key?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_reason?: string | null
          client_line_id?: string | null
          combo_components?: Json | null
          created_at?: string
          discount_amount?: number
          discount_reason?: string | null
          discount_type?: string | null
          discount_value?: number | null
          dispatch_station?: string | null
          dispatch_stations?: string[] | null
          id?: string
          is_cancelled?: boolean
          is_locked?: boolean
          is_promo_gift?: boolean
          kitchen_status?: string
          line_total?: number
          modifier_ingredients_deducted?: Json | null
          modifiers?: NonNullable<Json>
          modifiers_total?: number
          name_snapshot?: string
          order_id?: string
          prep_started_at?: string | null
          product_id?: string
          promotion_id?: string | null
          quantity?: number
          ready_at?: string | null
          sent_to_kitchen_at?: string | null
          served_at?: string | null
          served_by?: string | null
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "order_items_promotion_id_fkey"
            columns: ["promotion_id"]
            isOneToOne: false
            referencedRelation: "promotions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_served_by_fkey"
            columns: ["served_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      order_payments: {
        Row: {
          amount: number
          cash_received: number | null
          change_given: number | null
          id: string
          method: Database["public"]["Enums"]["payment_method"]
          order_id: string
          paid_at: string
          reference: string | null
          session_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          cash_received?: number | null
          change_given?: number | null
          id?: string
          method: Database["public"]["Enums"]["payment_method"]
          order_id: string
          paid_at?: string
          reference?: string | null
          session_id?: string | null
        }
        Update: {
          amount?: number
          cash_received?: number | null
          change_given?: number | null
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          order_id?: string
          paid_at?: string
          reference?: string | null
          session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "order_payments_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "pos_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      order_sequences: {
        Row: {
          date: string
          last_number: number
        }
        ComputedFields: never
        Insert: {
          date: string
          last_number?: number
        }
        Update: {
          date?: string
          last_number?: number
        }
        Relationships: []
      }
      orders: {
        Row: {
          b2b_delivered_at: string | null
          b2b_stock_consumed_at: string | null
          created_at: string
          created_via: string
          customer_id: string | null
          discount_amount: number
          discount_authorized_by: string | null
          discount_reason: string | null
          discount_type: string | null
          discount_value: number | null
          financial_import_document_id: string | null
          id: string
          idempotency_key: string | null
          import_reference: string | null
          invoice_number: string | null
          is_held: boolean
          is_historical_import: boolean
          loyalty_points_earned: number
          loyalty_points_redeemed: number
          loyalty_redemption_amount: number
          notes: string | null
          order_number: string
          order_type: Database["public"]["Enums"]["order_type"]
          outstanding_at: string | null
          paid_at: string | null
          pickup_date: string | null
          promotion_total: number
          recipe_consumption_revision: number | null
          sent_to_kitchen_at: string | null
          served_by: string | null
          session_id: string | null
          status: Database["public"]["Enums"]["order_status"]
          subtotal: number
          table_number: string | null
          tax_amount: number
          total: number
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
          waiter_id: string | null
        }
        ComputedFields: never
        Insert: {
          b2b_delivered_at?: string | null
          b2b_stock_consumed_at?: string | null
          created_at?: string
          created_via?: string
          customer_id?: string | null
          discount_amount?: number
          discount_authorized_by?: string | null
          discount_reason?: string | null
          discount_type?: string | null
          discount_value?: number | null
          financial_import_document_id?: string | null
          id?: string
          idempotency_key?: string | null
          import_reference?: string | null
          invoice_number?: string | null
          is_held?: boolean
          is_historical_import?: boolean
          loyalty_points_earned?: number
          loyalty_points_redeemed?: number
          loyalty_redemption_amount?: number
          notes?: string | null
          order_number: string
          order_type?: Database["public"]["Enums"]["order_type"]
          outstanding_at?: string | null
          paid_at?: string | null
          pickup_date?: string | null
          promotion_total?: number
          recipe_consumption_revision?: number | null
          sent_to_kitchen_at?: string | null
          served_by?: string | null
          session_id?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          subtotal: number
          table_number?: string | null
          tax_amount: number
          total: number
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
          waiter_id?: string | null
        }
        Update: {
          b2b_delivered_at?: string | null
          b2b_stock_consumed_at?: string | null
          created_at?: string
          created_via?: string
          customer_id?: string | null
          discount_amount?: number
          discount_authorized_by?: string | null
          discount_reason?: string | null
          discount_type?: string | null
          discount_value?: number | null
          financial_import_document_id?: string | null
          id?: string
          idempotency_key?: string | null
          import_reference?: string | null
          invoice_number?: string | null
          is_held?: boolean
          is_historical_import?: boolean
          loyalty_points_earned?: number
          loyalty_points_redeemed?: number
          loyalty_redemption_amount?: number
          notes?: string | null
          order_number?: string
          order_type?: Database["public"]["Enums"]["order_type"]
          outstanding_at?: string | null
          paid_at?: string | null
          pickup_date?: string | null
          promotion_total?: number
          recipe_consumption_revision?: number | null
          sent_to_kitchen_at?: string | null
          served_by?: string | null
          session_id?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          subtotal?: number
          table_number?: string | null
          tax_amount?: number
          total?: number
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
          waiter_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_discount_authorized_by_fkey"
            columns: ["discount_authorized_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_financial_import_document_id_fkey"
            columns: ["financial_import_document_id"]
            isOneToOne: true
            referencedRelation: "historical_import_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_served_by_fkey"
            columns: ["served_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "pos_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_waiter_id_fkey"
            columns: ["waiter_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_method_corrections: {
        Row: {
          amount: number
          corrected_by: string
          created_at: string
          id: string
          idempotency_key: string
          journal_entry_id: string | null
          new_method: Database["public"]["Enums"]["payment_method"]
          old_method: Database["public"]["Enums"]["payment_method"]
          order_id: string
          payment_id: string
          reason: string
          result: Json | null
          session_closed: boolean
          session_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          corrected_by: string
          created_at?: string
          id?: string
          idempotency_key: string
          journal_entry_id?: string | null
          new_method: Database["public"]["Enums"]["payment_method"]
          old_method: Database["public"]["Enums"]["payment_method"]
          order_id: string
          payment_id: string
          reason: string
          result?: Json | null
          session_closed: boolean
          session_id?: string | null
        }
        Update: {
          amount?: number
          corrected_by?: string
          created_at?: string
          id?: string
          idempotency_key?: string
          journal_entry_id?: string | null
          new_method?: Database["public"]["Enums"]["payment_method"]
          old_method?: Database["public"]["Enums"]["payment_method"]
          order_id?: string
          payment_id?: string
          reason?: string
          result?: Json | null
          session_closed?: boolean
          session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_method_corrections_corrected_by_fkey"
            columns: ["corrected_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_method_corrections_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_method_corrections_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_method_corrections_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "payment_method_corrections_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "order_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_method_corrections_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "pos_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_deduction_orders: {
        Row: {
          amount: number
          deduction_id: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          deduction_id: string
          order_id: string
        }
        Update: {
          amount?: number
          deduction_id?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_deduction_orders_deduction_id_fkey"
            columns: ["deduction_id"]
            isOneToOne: false
            referencedRelation: "payroll_deductions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_deduction_orders_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_deduction_orders_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      payroll_deductions: {
        Row: {
          approved_by: string | null
          created_at: string
          created_by: string
          customer_id: string
          employee_id: string
          entry_date: string
          id: string
          idempotency_key: string
          journal_entry_id: string
          note: string
          request: NonNullable<Json>
          result: NonNullable<Json>
          total: number
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          created_at?: string
          created_by: string
          customer_id: string
          employee_id: string
          entry_date: string
          id?: string
          idempotency_key: string
          journal_entry_id: string
          note: string
          request: NonNullable<Json>
          result: NonNullable<Json>
          total: number
        }
        Update: {
          approved_by?: string | null
          created_at?: string
          created_by?: string
          customer_id?: string
          employee_id?: string
          entry_date?: string
          id?: string
          idempotency_key?: string
          journal_entry_id?: string
          note?: string
          request?: NonNullable<Json>
          result?: NonNullable<Json>
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "payroll_deductions_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_deductions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_deductions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_deductions_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_deductions_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: true
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      permissions: {
        Row: {
          action: string
          code: string
          created_at: string
          description: string | null
          module: string
        }
        ComputedFields: never
        Insert: {
          action: string
          code: string
          created_at?: string
          description?: string | null
          module: string
        }
        Update: {
          action?: string
          code?: string
          created_at?: string
          description?: string | null
          module?: string
        }
        Relationships: []
      }
      po_invoice_results: {
        Row: {
          actor_id: string
          created_at: string
          idempotency_key: string
          po_id: string
          request_payload: NonNullable<Json>
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          idempotency_key: string
          po_id: string
          request_payload: NonNullable<Json>
          result: NonNullable<Json>
        }
        Update: {
          actor_id?: string
          created_at?: string
          idempotency_key?: string
          po_id?: string
          request_payload?: NonNullable<Json>
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "po_invoice_results_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "po_invoice_results_po_id_fkey"
            columns: ["po_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      pos_devices: {
        Row: {
          device_token: string
          first_seen_at: string
          id: string
          is_active: boolean
          is_registered: boolean
          kind: string
          label: string
          last_seen_at: string
          registered_at: string | null
          registered_by: string | null
        }
        ComputedFields: never
        Insert: {
          device_token: string
          first_seen_at?: string
          id?: string
          is_active?: boolean
          is_registered?: boolean
          kind?: string
          label: string
          last_seen_at?: string
          registered_at?: string | null
          registered_by?: string | null
        }
        Update: {
          device_token?: string
          first_seen_at?: string
          id?: string
          is_active?: boolean
          is_registered?: boolean
          kind?: string
          label?: string
          last_seen_at?: string
          registered_at?: string | null
          registered_by?: string | null
        }
        Relationships: []
      }
      pos_events: {
        Row: {
          actor_id: string | null
          amount: number | null
          client_event_id: string
          device_id: string
          device_seq: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id: string
          occurred_at: string
          order_id: string | null
          order_item_id: string | null
          order_number_snap: string | null
          payload: NonNullable<Json>
          reason: string | null
          recorded_at: string
          session_id: string | null
          synced_by: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount?: number | null
          client_event_id: string
          device_id: string
          device_seq?: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Update: {
          actor_id?: string | null
          amount?: number | null
          client_event_id?: string
          device_id?: string
          device_seq?: number | null
          event_type?: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at?: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Relationships: []
      }
      pos_events_2026_07: {
        Row: {
          actor_id: string | null
          amount: number | null
          client_event_id: string
          device_id: string
          device_seq: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id: string
          occurred_at: string
          order_id: string | null
          order_item_id: string | null
          order_number_snap: string | null
          payload: NonNullable<Json>
          reason: string | null
          recorded_at: string
          session_id: string | null
          synced_by: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount?: number | null
          client_event_id: string
          device_id: string
          device_seq?: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Update: {
          actor_id?: string | null
          amount?: number | null
          client_event_id?: string
          device_id?: string
          device_seq?: number | null
          event_type?: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at?: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Relationships: []
      }
      pos_events_2026_08: {
        Row: {
          actor_id: string | null
          amount: number | null
          client_event_id: string
          device_id: string
          device_seq: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id: string
          occurred_at: string
          order_id: string | null
          order_item_id: string | null
          order_number_snap: string | null
          payload: NonNullable<Json>
          reason: string | null
          recorded_at: string
          session_id: string | null
          synced_by: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount?: number | null
          client_event_id: string
          device_id: string
          device_seq?: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Update: {
          actor_id?: string | null
          amount?: number | null
          client_event_id?: string
          device_id?: string
          device_seq?: number | null
          event_type?: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at?: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Relationships: []
      }
      pos_events_2026_09: {
        Row: {
          actor_id: string | null
          amount: number | null
          client_event_id: string
          device_id: string
          device_seq: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id: string
          occurred_at: string
          order_id: string | null
          order_item_id: string | null
          order_number_snap: string | null
          payload: NonNullable<Json>
          reason: string | null
          recorded_at: string
          session_id: string | null
          synced_by: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount?: number | null
          client_event_id: string
          device_id: string
          device_seq?: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Update: {
          actor_id?: string | null
          amount?: number | null
          client_event_id?: string
          device_id?: string
          device_seq?: number | null
          event_type?: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at?: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Relationships: []
      }
      pos_events_2026_10: {
        Row: {
          actor_id: string | null
          amount: number | null
          client_event_id: string
          device_id: string
          device_seq: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id: string
          occurred_at: string
          order_id: string | null
          order_item_id: string | null
          order_number_snap: string | null
          payload: NonNullable<Json>
          reason: string | null
          recorded_at: string
          session_id: string | null
          synced_by: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount?: number | null
          client_event_id: string
          device_id: string
          device_seq?: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Update: {
          actor_id?: string | null
          amount?: number | null
          client_event_id?: string
          device_id?: string
          device_seq?: number | null
          event_type?: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at?: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Relationships: []
      }
      pos_events_2026_11: {
        Row: {
          actor_id: string | null
          amount: number | null
          client_event_id: string
          device_id: string
          device_seq: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id: string
          occurred_at: string
          order_id: string | null
          order_item_id: string | null
          order_number_snap: string | null
          payload: NonNullable<Json>
          reason: string | null
          recorded_at: string
          session_id: string | null
          synced_by: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount?: number | null
          client_event_id: string
          device_id: string
          device_seq?: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Update: {
          actor_id?: string | null
          amount?: number | null
          client_event_id?: string
          device_id?: string
          device_seq?: number | null
          event_type?: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at?: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Relationships: []
      }
      pos_events_2026_12: {
        Row: {
          actor_id: string | null
          amount: number | null
          client_event_id: string
          device_id: string
          device_seq: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id: string
          occurred_at: string
          order_id: string | null
          order_item_id: string | null
          order_number_snap: string | null
          payload: NonNullable<Json>
          reason: string | null
          recorded_at: string
          session_id: string | null
          synced_by: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount?: number | null
          client_event_id: string
          device_id: string
          device_seq?: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Update: {
          actor_id?: string | null
          amount?: number | null
          client_event_id?: string
          device_id?: string
          device_seq?: number | null
          event_type?: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at?: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Relationships: []
      }
      pos_events_2027_01: {
        Row: {
          actor_id: string | null
          amount: number | null
          client_event_id: string
          device_id: string
          device_seq: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id: string
          occurred_at: string
          order_id: string | null
          order_item_id: string | null
          order_number_snap: string | null
          payload: NonNullable<Json>
          reason: string | null
          recorded_at: string
          session_id: string | null
          synced_by: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount?: number | null
          client_event_id: string
          device_id: string
          device_seq?: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Update: {
          actor_id?: string | null
          amount?: number | null
          client_event_id?: string
          device_id?: string
          device_seq?: number | null
          event_type?: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at?: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Relationships: []
      }
      pos_events_2027_02: {
        Row: {
          actor_id: string | null
          amount: number | null
          client_event_id: string
          device_id: string
          device_seq: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id: string
          occurred_at: string
          order_id: string | null
          order_item_id: string | null
          order_number_snap: string | null
          payload: NonNullable<Json>
          reason: string | null
          recorded_at: string
          session_id: string | null
          synced_by: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount?: number | null
          client_event_id: string
          device_id: string
          device_seq?: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Update: {
          actor_id?: string | null
          amount?: number | null
          client_event_id?: string
          device_id?: string
          device_seq?: number | null
          event_type?: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at?: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Relationships: []
      }
      pos_events_default: {
        Row: {
          actor_id: string | null
          amount: number | null
          client_event_id: string
          device_id: string
          device_seq: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id: string
          occurred_at: string
          order_id: string | null
          order_item_id: string | null
          order_number_snap: string | null
          payload: NonNullable<Json>
          reason: string | null
          recorded_at: string
          session_id: string | null
          synced_by: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount?: number | null
          client_event_id: string
          device_id: string
          device_seq?: number | null
          event_type: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Update: {
          actor_id?: string | null
          amount?: number | null
          client_event_id?: string
          device_id?: string
          device_seq?: number | null
          event_type?: Database["public"]["Enums"]["pos_event_type"]
          id?: string
          occurred_at?: string
          order_id?: string | null
          order_item_id?: string | null
          order_number_snap?: string | null
          payload?: NonNullable<Json>
          reason?: string | null
          recorded_at?: string
          session_id?: string | null
          synced_by?: string | null
        }
        Relationships: []
      }
      pos_payment_attempt_keys: {
        Row: {
          actor_id: string
          created_at: string
          key: string
          order_id: string
          request: NonNullable<Json>
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          key: string
          order_id: string
          request: NonNullable<Json>
          result: NonNullable<Json>
        }
        Update: {
          actor_id?: string
          created_at?: string
          key?: string
          order_id?: string
          request?: NonNullable<Json>
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "pos_payment_attempt_keys_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pos_payment_attempt_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pos_payment_attempt_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      pos_sessions: {
        Row: {
          cash_in_total: number
          cash_out_total: number
          closed_at: string | null
          closed_by: string | null
          closing_cash: number | null
          closing_denominations: Json | null
          closing_notes: string | null
          closing_order_count: number | null
          closing_payment_totals: Json | null
          closing_sales_total: number | null
          counted_card: number | null
          counted_qris: number | null
          expected_cash: number | null
          id: string
          opened_at: string
          opened_by: string
          opening_cash: number
          opening_denominations: Json | null
          opening_notes: string | null
          status: Database["public"]["Enums"]["shift_status"]
          terminal_id: string | null
          variance_approved_by: string | null
          variance_total: number | null
        }
        ComputedFields: never
        Insert: {
          cash_in_total?: number
          cash_out_total?: number
          closed_at?: string | null
          closed_by?: string | null
          closing_cash?: number | null
          closing_denominations?: Json | null
          closing_notes?: string | null
          closing_order_count?: number | null
          closing_payment_totals?: Json | null
          closing_sales_total?: number | null
          counted_card?: number | null
          counted_qris?: number | null
          expected_cash?: number | null
          id?: string
          opened_at?: string
          opened_by: string
          opening_cash: number
          opening_denominations?: Json | null
          opening_notes?: string | null
          status?: Database["public"]["Enums"]["shift_status"]
          terminal_id?: string | null
          variance_approved_by?: string | null
          variance_total?: number | null
        }
        Update: {
          cash_in_total?: number
          cash_out_total?: number
          closed_at?: string | null
          closed_by?: string | null
          closing_cash?: number | null
          closing_denominations?: Json | null
          closing_notes?: string | null
          closing_order_count?: number | null
          closing_payment_totals?: Json | null
          closing_sales_total?: number | null
          counted_card?: number | null
          counted_qris?: number | null
          expected_cash?: number | null
          id?: string
          opened_at?: string
          opened_by?: string
          opening_cash?: number
          opening_denominations?: Json | null
          opening_notes?: string | null
          status?: Database["public"]["Enums"]["shift_status"]
          terminal_id?: string | null
          variance_approved_by?: string | null
          variance_total?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pos_sessions_closed_by_fkey"
            columns: ["closed_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pos_sessions_opened_by_fkey"
            columns: ["opened_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pos_sessions_terminal_id_fkey"
            columns: ["terminal_id"]
            isOneToOne: false
            referencedRelation: "lan_devices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pos_sessions_variance_approved_by_fkey"
            columns: ["variance_approved_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      product_category_prices: {
        Row: {
          created_at: string
          customer_category_id: string
          price: number
          product_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_category_id: string
          price: number
          product_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_category_id?: string
          price?: number
          product_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_category_prices_customer_category_id_fkey"
            columns: ["customer_category_id"]
            isOneToOne: false
            referencedRelation: "customer_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_category_prices_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_category_prices_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_category_prices_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      product_modifiers: {
        Row: {
          category_id: string | null
          created_at: string
          deleted_at: string | null
          group_name: string
          group_required: boolean
          group_sort_order: number
          group_type: Database["public"]["Enums"]["modifier_group_type"]
          id: string
          ingredients_to_deduct: NonNullable<Json>
          is_active: boolean
          is_default: boolean
          option_icon: string | null
          option_label: string
          option_sort_order: number
          price_adjustment: number
          product_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          created_at?: string
          deleted_at?: string | null
          group_name: string
          group_required?: boolean
          group_sort_order?: number
          group_type?: Database["public"]["Enums"]["modifier_group_type"]
          id?: string
          ingredients_to_deduct?: NonNullable<Json>
          is_active?: boolean
          is_default?: boolean
          option_icon?: string | null
          option_label: string
          option_sort_order?: number
          price_adjustment?: number
          product_id?: string | null
          updated_at?: string
        }
        Update: {
          category_id?: string | null
          created_at?: string
          deleted_at?: string | null
          group_name?: string
          group_required?: boolean
          group_sort_order?: number
          group_type?: Database["public"]["Enums"]["modifier_group_type"]
          id?: string
          ingredients_to_deduct?: NonNullable<Json>
          is_active?: boolean
          is_default?: boolean
          option_icon?: string | null
          option_label?: string
          option_sort_order?: number
          price_adjustment?: number
          product_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_modifiers_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_modifiers_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_modifiers_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_modifiers_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      product_sections: {
        Row: {
          created_at: string
          is_primary: boolean
          product_id: string
          section_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          is_primary?: boolean
          product_id: string
          section_id: string
        }
        Update: {
          created_at?: string
          is_primary?: boolean
          product_id?: string
          section_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_sections_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_sections_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_sections_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_sections_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
        ]
      }
      product_unit_alternatives: {
        Row: {
          code: string
          created_at: string
          deleted_at: string | null
          display_order: number
          factor_to_base: number
          id: string
          product_id: string
          tags: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          deleted_at?: string | null
          display_order?: number
          factor_to_base: number
          id?: string
          product_id: string
          tags?: string[]
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          deleted_at?: string | null
          display_order?: number
          factor_to_base?: number
          id?: string
          product_id?: string
          tags?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_unit_alternatives_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_unit_alternatives_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_unit_alternatives_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      product_unit_contexts: {
        Row: {
          created_at: string
          product_id: string
          purchase_unit: string
          recipe_unit: string
          sales_unit: string
          stock_opname_unit: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          product_id: string
          purchase_unit: string
          recipe_unit: string
          sales_unit: string
          stock_opname_unit: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          product_id?: string
          purchase_unit?: string
          recipe_unit?: string
          sales_unit?: string
          stock_opname_unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_unit_contexts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_unit_contexts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_unit_contexts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      production_batches: {
        Row: {
          batch_number: string
          completed_at: string | null
          created_at: string
          id: string
          idempotency_key: string | null
          notes: string | null
          scheduled_at: string | null
          staff_id: string | null
          started_at: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          batch_number: string
          completed_at?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string | null
          notes?: string | null
          scheduled_at?: string | null
          staff_id?: string | null
          started_at?: string
          status?: string
          updated_at?: string
        }
        Update: {
          batch_number?: string
          completed_at?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string | null
          notes?: string | null
          scheduled_at?: string | null
          staff_id?: string | null
          started_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_batches_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      production_records: {
        Row: {
          actual_yield_qty: number | null
          batch_id: string | null
          batch_number: string | null
          created_at: string
          expected_yield_qty: number | null
          id: string
          idempotency_key: string | null
          je_posted: boolean
          materials_breakdown: Json | null
          materials_consumed: boolean
          notes: string | null
          product_id: string
          production_date: string
          production_number: string
          quantity_produced: number
          quantity_waste: number
          recipe_version_id: string | null
          reverted_at: string | null
          reverted_by: string | null
          reverted_reason: string | null
          section_id: string | null
          staff_id: string | null
          stock_updated: boolean
          updated_at: string
          waste_reason: Database["public"]["Enums"]["waste_reason"] | null
          yield_variance_pct: number | null
          yield_variance_reason: string | null
        }
        ComputedFields: never
        Insert: {
          actual_yield_qty?: number | null
          batch_id?: string | null
          batch_number?: string | null
          created_at?: string
          expected_yield_qty?: number | null
          id?: string
          idempotency_key?: string | null
          je_posted?: boolean
          materials_breakdown?: Json | null
          materials_consumed?: boolean
          notes?: string | null
          product_id: string
          production_date?: string
          production_number: string
          quantity_produced: number
          quantity_waste?: number
          recipe_version_id?: string | null
          reverted_at?: string | null
          reverted_by?: string | null
          reverted_reason?: string | null
          section_id?: string | null
          staff_id?: string | null
          stock_updated?: boolean
          updated_at?: string
          waste_reason?: Database["public"]["Enums"]["waste_reason"] | null
          yield_variance_pct?: never
          yield_variance_reason?: string | null
        }
        Update: {
          actual_yield_qty?: number | null
          batch_id?: string | null
          batch_number?: string | null
          created_at?: string
          expected_yield_qty?: number | null
          id?: string
          idempotency_key?: string | null
          je_posted?: boolean
          materials_breakdown?: Json | null
          materials_consumed?: boolean
          notes?: string | null
          product_id?: string
          production_date?: string
          production_number?: string
          quantity_produced?: number
          quantity_waste?: number
          recipe_version_id?: string | null
          reverted_at?: string | null
          reverted_by?: string | null
          reverted_reason?: string | null
          section_id?: string | null
          staff_id?: string | null
          stock_updated?: boolean
          updated_at?: string
          waste_reason?: Database["public"]["Enums"]["waste_reason"] | null
          yield_variance_pct?: never
          yield_variance_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "production_records_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "production_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_records_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "production_records_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_records_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "production_records_recipe_version_id_fkey"
            columns: ["recipe_version_id"]
            isOneToOne: false
            referencedRelation: "recipe_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_records_reverted_by_fkey"
            columns: ["reverted_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_records_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_records_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          available_for_sale: boolean
          category_id: string
          combo_base_price: number | null
          combo_display_order: number
          cost_price: number
          created_at: string
          current_stock: number
          deduct_stock: boolean
          default_shelf_life_hours: number | null
          deleted_at: string | null
          description: string | null
          dispatch_stations: string[] | null
          display_count_mode: Database["public"]["Enums"]["display_count_mode"]
          display_day_end_rule: Database["public"]["Enums"]["display_day_end_rule"]
          display_feed: Database["public"]["Enums"]["display_feed"]
          display_max_age_hours: number | null
          id: string
          image_url: string | null
          is_active: boolean
          is_delight_combo: boolean
          is_display_item: boolean
          is_favorite: boolean
          is_semi_finished: boolean
          is_test: boolean
          min_stock_threshold: number
          name: string
          parent_product_id: string | null
          product_type: string
          production_rounding_step: number | null
          retail_price: number
          sku: string
          target_gross_margin_pct: number | null
          track_inventory: boolean
          unit: string
          updated_at: string
          variant_axis: Database["public"]["Enums"]["variant_axis_type"] | null
          variant_label: string | null
          variant_sort_order: number
          visible_on_pos: boolean
          wholesale_price: number | null
        }
        ComputedFields: never
        Insert: {
          available_for_sale?: boolean
          category_id: string
          combo_base_price?: number | null
          combo_display_order?: number
          cost_price?: number
          created_at?: string
          current_stock?: number
          deduct_stock?: boolean
          default_shelf_life_hours?: number | null
          deleted_at?: string | null
          description?: string | null
          dispatch_stations?: string[] | null
          display_count_mode?: Database["public"]["Enums"]["display_count_mode"]
          display_day_end_rule?: Database["public"]["Enums"]["display_day_end_rule"]
          display_feed?: Database["public"]["Enums"]["display_feed"]
          display_max_age_hours?: number | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          is_delight_combo?: boolean
          is_display_item?: boolean
          is_favorite?: boolean
          is_semi_finished?: boolean
          is_test?: boolean
          min_stock_threshold?: number
          name: string
          parent_product_id?: string | null
          product_type?: string
          production_rounding_step?: number | null
          retail_price: number
          sku: string
          target_gross_margin_pct?: number | null
          track_inventory?: boolean
          unit?: string
          updated_at?: string
          variant_axis?: Database["public"]["Enums"]["variant_axis_type"] | null
          variant_label?: string | null
          variant_sort_order?: number
          visible_on_pos?: boolean
          wholesale_price?: number | null
        }
        Update: {
          available_for_sale?: boolean
          category_id?: string
          combo_base_price?: number | null
          combo_display_order?: number
          cost_price?: number
          created_at?: string
          current_stock?: number
          deduct_stock?: boolean
          default_shelf_life_hours?: number | null
          deleted_at?: string | null
          description?: string | null
          dispatch_stations?: string[] | null
          display_count_mode?: Database["public"]["Enums"]["display_count_mode"]
          display_day_end_rule?: Database["public"]["Enums"]["display_day_end_rule"]
          display_feed?: Database["public"]["Enums"]["display_feed"]
          display_max_age_hours?: number | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          is_delight_combo?: boolean
          is_display_item?: boolean
          is_favorite?: boolean
          is_semi_finished?: boolean
          is_test?: boolean
          min_stock_threshold?: number
          name?: string
          parent_product_id?: string | null
          product_type?: string
          production_rounding_step?: number | null
          retail_price?: number
          sku?: string
          target_gross_margin_pct?: number | null
          track_inventory?: boolean
          unit?: string
          updated_at?: string
          variant_axis?: Database["public"]["Enums"]["variant_axis_type"] | null
          variant_label?: string | null
          variant_sort_order?: number
          visible_on_pos?: boolean
          wholesale_price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_parent_product_id_fkey"
            columns: ["parent_product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "products_parent_product_id_fkey"
            columns: ["parent_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_parent_product_id_fkey"
            columns: ["parent_product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      promotion_applications: {
        Row: {
          amount: number
          created_at: string
          description: string
          id: string
          order_id: string
          promotion_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          description: string
          id?: string
          order_id: string
          promotion_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          description?: string
          id?: string
          order_id?: string
          promotion_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "promotion_applications_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotion_applications_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "promotion_applications_promotion_id_fkey"
            columns: ["promotion_id"]
            isOneToOne: false
            referencedRelation: "promotions"
            referencedColumns: ["id"]
          },
        ]
      }
      promotions: {
        Row: {
          bogo_buy_quantity: number | null
          bogo_get_product_id: string | null
          bogo_get_quantity: number | null
          bogo_reward_discount_pct: number | null
          bogo_reward_product_ids: string[]
          bogo_reward_qty: number | null
          bogo_trigger_product_ids: string[]
          bogo_trigger_qty: number | null
          bundle_price: number | null
          bundle_product_ids: string[] | null
          created_at: string
          customer_category_ids: string[]
          customer_tier_ids: string[]
          day_of_week_mask: number
          deleted_at: string | null
          description: string | null
          discount_value: number | null
          end_at: string | null
          end_hour: number | null
          gift_product_id: string | null
          gift_qty: number
          id: string
          is_active: boolean
          max_discount_amount: number | null
          max_uses: number | null
          max_uses_per_customer: number | null
          min_items_total: number
          name: string
          priority: number
          scope: Database["public"]["Enums"]["promotion_scope"] | null
          scope_category_ids: string[]
          scope_product_ids: string[]
          slug: string
          stackable_with_manual: boolean
          stackable_with_promo: boolean
          start_at: string | null
          start_hour: number | null
          threshold_amount: number | null
          threshold_type: string | null
          type: Database["public"]["Enums"]["promotion_type"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bogo_buy_quantity?: number | null
          bogo_get_product_id?: string | null
          bogo_get_quantity?: number | null
          bogo_reward_discount_pct?: number | null
          bogo_reward_product_ids?: string[]
          bogo_reward_qty?: number | null
          bogo_trigger_product_ids?: string[]
          bogo_trigger_qty?: number | null
          bundle_price?: number | null
          bundle_product_ids?: string[] | null
          created_at?: string
          customer_category_ids?: string[]
          customer_tier_ids?: string[]
          day_of_week_mask?: number
          deleted_at?: string | null
          description?: string | null
          discount_value?: number | null
          end_at?: string | null
          end_hour?: number | null
          gift_product_id?: string | null
          gift_qty?: number
          id?: string
          is_active?: boolean
          max_discount_amount?: number | null
          max_uses?: number | null
          max_uses_per_customer?: number | null
          min_items_total?: number
          name: string
          priority?: number
          scope?: Database["public"]["Enums"]["promotion_scope"] | null
          scope_category_ids?: string[]
          scope_product_ids?: string[]
          slug: string
          stackable_with_manual?: boolean
          stackable_with_promo?: boolean
          start_at?: string | null
          start_hour?: number | null
          threshold_amount?: number | null
          threshold_type?: string | null
          type: Database["public"]["Enums"]["promotion_type"]
          updated_at?: string
        }
        Update: {
          bogo_buy_quantity?: number | null
          bogo_get_product_id?: string | null
          bogo_get_quantity?: number | null
          bogo_reward_discount_pct?: number | null
          bogo_reward_product_ids?: string[]
          bogo_reward_qty?: number | null
          bogo_trigger_product_ids?: string[]
          bogo_trigger_qty?: number | null
          bundle_price?: number | null
          bundle_product_ids?: string[] | null
          created_at?: string
          customer_category_ids?: string[]
          customer_tier_ids?: string[]
          day_of_week_mask?: number
          deleted_at?: string | null
          description?: string | null
          discount_value?: number | null
          end_at?: string | null
          end_hour?: number | null
          gift_product_id?: string | null
          gift_qty?: number
          id?: string
          is_active?: boolean
          max_discount_amount?: number | null
          max_uses?: number | null
          max_uses_per_customer?: number | null
          min_items_total?: number
          name?: string
          priority?: number
          scope?: Database["public"]["Enums"]["promotion_scope"] | null
          scope_category_ids?: string[]
          scope_product_ids?: string[]
          slug?: string
          stackable_with_manual?: boolean
          stackable_with_promo?: boolean
          start_at?: string | null
          start_hour?: number | null
          threshold_amount?: number | null
          threshold_type?: string | null
          type?: Database["public"]["Enums"]["promotion_type"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "promotions_bogo_get_product_id_fkey"
            columns: ["bogo_get_product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "promotions_bogo_get_product_id_fkey"
            columns: ["bogo_get_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotions_bogo_get_product_id_fkey"
            columns: ["bogo_get_product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "promotions_gift_product_id_fkey"
            columns: ["gift_product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "promotions_gift_product_id_fkey"
            columns: ["gift_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promotions_gift_product_id_fkey"
            columns: ["gift_product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      purchase_order_invoice_checks: {
        Row: {
          actor_id: string
          corrections: Json | null
          created_at: string
          extraction: Json | null
          findings: NonNullable<Json>
          id: string
          idempotency_key: string
          invoice_path: string
          message: string | null
          model: string | null
          override_reason: string | null
          po_fingerprint: string
          po_id: string
          reasons: string[]
          seq: number
          status: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          corrections?: Json | null
          created_at?: string
          extraction?: Json | null
          findings?: NonNullable<Json>
          id?: string
          idempotency_key: string
          invoice_path: string
          message?: string | null
          model?: string | null
          override_reason?: string | null
          po_fingerprint: string
          po_id: string
          reasons?: string[]
          seq?: never
          status: string
        }
        Update: {
          actor_id?: string
          corrections?: Json | null
          created_at?: string
          extraction?: Json | null
          findings?: NonNullable<Json>
          id?: string
          idempotency_key?: string
          invoice_path?: string
          message?: string | null
          model?: string | null
          override_reason?: string | null
          po_fingerprint?: string
          po_id?: string
          reasons?: string[]
          seq?: never
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_order_invoice_checks_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_invoice_checks_po_id_fkey"
            columns: ["po_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_order_items: {
        Row: {
          created_at: string
          discount_amount: number
          id: string
          notes: string | null
          po_id: string
          product_id: string
          quantity: number
          received_quantity: number
          subtotal: number | null
          unit: string
          unit_cost: number
          unit_factor_to_base: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          discount_amount?: number
          id?: string
          notes?: string | null
          po_id: string
          product_id: string
          quantity: number
          received_quantity?: number
          subtotal?: never
          unit: string
          unit_cost: number
          unit_factor_to_base?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          discount_amount?: number
          id?: string
          notes?: string | null
          po_id?: string
          product_id?: string
          quantity?: number
          received_quantity?: number
          subtotal?: never
          unit?: string
          unit_cost?: number
          unit_factor_to_base?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_order_items_po_id_fkey"
            columns: ["po_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "purchase_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      purchase_orders: {
        Row: {
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          delivery_fee: number
          discount_amount: number
          expected_date: string | null
          financial_import_document_id: string | null
          id: string
          idempotency_key: string | null
          import_reference: string | null
          invoice_exempt: boolean
          invoice_path: string | null
          is_historical_import: boolean
          metadata: NonNullable<Json>
          notes: string | null
          order_date: string
          payment_terms: string
          po_number: string
          received_by: string | null
          received_date: string | null
          status: string
          subtotal: number
          supplier_id: string
          total_amount: number
          updated_at: string
          vat_amount: number
          po_paid_amount: number | null
          po_payment_status: string | null
        }
        ComputedFields: "po_paid_amount" | "po_payment_status"
        Insert: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          delivery_fee?: number
          discount_amount?: number
          expected_date?: string | null
          financial_import_document_id?: string | null
          id?: string
          idempotency_key?: string | null
          import_reference?: string | null
          invoice_exempt?: boolean
          invoice_path?: string | null
          is_historical_import?: boolean
          metadata?: NonNullable<Json>
          notes?: string | null
          order_date?: string
          payment_terms?: string
          po_number: string
          received_by?: string | null
          received_date?: string | null
          status?: string
          subtotal?: number
          supplier_id: string
          total_amount?: number
          updated_at?: string
          vat_amount?: number
        }
        Update: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          delivery_fee?: number
          discount_amount?: number
          expected_date?: string | null
          financial_import_document_id?: string | null
          id?: string
          idempotency_key?: string | null
          import_reference?: string | null
          invoice_exempt?: boolean
          invoice_path?: string | null
          is_historical_import?: boolean
          metadata?: NonNullable<Json>
          notes?: string | null
          order_date?: string
          payment_terms?: string
          po_number?: string
          received_by?: string | null
          received_date?: string | null
          status?: string
          subtotal?: number
          supplier_id?: string
          total_amount?: number
          updated_at?: string
          vat_amount?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_financial_import_document_id_fkey"
            columns: ["financial_import_document_id"]
            isOneToOne: true
            referencedRelation: "historical_import_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_received_by_fkey"
            columns: ["received_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_payments: {
        Row: {
          amount: number
          created_at: string
          id: string
          idempotency_key: string
          method: string
          paid_at: string
          paid_by: string | null
          payment_group_id: string | null
          purchase_order_id: string
          reference: string | null
          reversal_of_id: string | null
          reversal_reason: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          idempotency_key: string
          method: string
          paid_at?: string
          paid_by?: string | null
          payment_group_id?: string | null
          purchase_order_id: string
          reference?: string | null
          reversal_of_id?: string | null
          reversal_reason?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          idempotency_key?: string
          method?: string
          paid_at?: string
          paid_by?: string | null
          payment_group_id?: string | null
          purchase_order_id?: string
          reference?: string | null
          reversal_of_id?: string | null
          reversal_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_payments_paid_by_fkey"
            columns: ["paid_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_payments_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_payments_reversal_of_id_fkey"
            columns: ["reversal_of_id"]
            isOneToOne: false
            referencedRelation: "purchase_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      receipt_templates: {
        Row: {
          created_at: string
          custom_css: string | null
          footer: string | null
          header: string | null
          id: string
          is_default: boolean
          name: string
          paper_size: string
          show_logo: boolean
          show_qr: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          custom_css?: string | null
          footer?: string | null
          header?: string | null
          id?: string
          is_default?: boolean
          name: string
          paper_size: string
          show_logo?: boolean
          show_qr?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          custom_css?: string | null
          footer?: string | null
          header?: string | null
          id?: string
          is_default?: boolean
          name?: string
          paper_size?: string
          show_logo?: boolean
          show_qr?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      recipe_versions: {
        Row: {
          change_note: string | null
          created_at: string
          created_by: string | null
          id: string
          product_id: string
          snapshot: NonNullable<Json>
          version_number: number
        }
        ComputedFields: never
        Insert: {
          change_note?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          product_id: string
          snapshot: NonNullable<Json>
          version_number: number
        }
        Update: {
          change_note?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          product_id?: string
          snapshot?: NonNullable<Json>
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "recipe_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_versions_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "recipe_versions_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_versions_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      recipes: {
        Row: {
          baker_percentage: number | null
          created_at: string
          deleted_at: string | null
          display_order: number | null
          id: string
          is_active: boolean
          is_baker_percentage: boolean
          material_id: string
          notes: string | null
          product_id: string
          quantity: number
          unit: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          baker_percentage?: number | null
          created_at?: string
          deleted_at?: string | null
          display_order?: number | null
          id?: string
          is_active?: boolean
          is_baker_percentage?: boolean
          material_id: string
          notes?: string | null
          product_id: string
          quantity: number
          unit: string
          updated_at?: string
        }
        Update: {
          baker_percentage?: number | null
          created_at?: string
          deleted_at?: string | null
          display_order?: number | null
          id?: string
          is_active?: boolean
          is_baker_percentage?: boolean
          material_id?: string
          notes?: string | null
          product_id?: string
          quantity?: number
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "recipes_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "recipes_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipes_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "recipes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "recipes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      refund_lines: {
        Row: {
          amount: number
          id: string
          order_item_id: string
          qty: number
          refund_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          id?: string
          order_item_id: string
          qty: number
          refund_id: string
        }
        Update: {
          amount?: number
          id?: string
          order_item_id?: string
          qty?: number
          refund_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "refund_lines_order_item_id_fkey"
            columns: ["order_item_id"]
            isOneToOne: false
            referencedRelation: "order_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refund_lines_refund_id_fkey"
            columns: ["refund_id"]
            isOneToOne: false
            referencedRelation: "refunds"
            referencedColumns: ["id"]
          },
        ]
      }
      refund_payments: {
        Row: {
          amount: number
          created_at: string
          id: string
          method: Database["public"]["Enums"]["payment_method"]
          reference: string | null
          refund_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          method: Database["public"]["Enums"]["payment_method"]
          reference?: string | null
          refund_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          reference?: string | null
          refund_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "refund_payments_refund_id_fkey"
            columns: ["refund_id"]
            isOneToOne: false
            referencedRelation: "refunds"
            referencedColumns: ["id"]
          },
        ]
      }
      refund_sequences: {
        Row: {
          date: string
          last_number: number
        }
        ComputedFields: never
        Insert: {
          date: string
          last_number?: number
        }
        Update: {
          date?: string
          last_number?: number
        }
        Relationships: []
      }
      refunds: {
        Row: {
          authorized_by: string
          created_at: string
          id: string
          idempotency_key: string | null
          is_full_void: boolean
          loyalty_points_restored: number
          loyalty_redemption_restored_amount: number
          order_id: string
          payment_session_id: string | null
          payment_source: string | null
          reason: string
          refund_number: string
          refunded_by: string
          session_id: string
          tax_refunded: number
          total: number
        }
        ComputedFields: never
        Insert: {
          authorized_by: string
          created_at?: string
          id?: string
          idempotency_key?: string | null
          is_full_void?: boolean
          loyalty_points_restored?: number
          loyalty_redemption_restored_amount?: number
          order_id: string
          payment_session_id?: string | null
          payment_source?: string | null
          reason: string
          refund_number: string
          refunded_by: string
          session_id: string
          tax_refunded?: number
          total: number
        }
        Update: {
          authorized_by?: string
          created_at?: string
          id?: string
          idempotency_key?: string | null
          is_full_void?: boolean
          loyalty_points_restored?: number
          loyalty_redemption_restored_amount?: number
          order_id?: string
          payment_session_id?: string | null
          payment_source?: string | null
          reason?: string
          refund_number?: string
          refunded_by?: string
          session_id?: string
          tax_refunded?: number
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "refunds_authorized_by_fkey"
            columns: ["authorized_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
          {
            foreignKeyName: "refunds_payment_session_id_fkey"
            columns: ["payment_session_id"]
            isOneToOne: false
            referencedRelation: "pos_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_refunded_by_fkey"
            columns: ["refunded_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "pos_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      restaurant_tables: {
        Row: {
          created_at: string
          deleted_at: string | null
          grid_x: number | null
          grid_y: number | null
          id: string
          is_active: boolean
          name: string
          seats: number
          section_id: string | null
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          grid_x?: number | null
          grid_y?: number | null
          id?: string
          is_active?: boolean
          name: string
          seats?: number
          section_id?: string | null
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          grid_x?: number | null
          grid_y?: number | null
          id?: string
          is_active?: boolean
          name?: string
          seats?: number
          section_id?: string | null
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "restaurant_tables_section_id_fkey"
            columns: ["section_id"]
            isOneToOne: false
            referencedRelation: "table_sections"
            referencedColumns: ["id"]
          },
        ]
      }
      role_permissions: {
        Row: {
          granted_at: string
          granted_by: string | null
          is_granted: boolean
          permission_code: string
          role_code: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_by?: string | null
          is_granted?: boolean
          permission_code: string
          role_code: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          is_granted?: boolean
          permission_code?: string
          role_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "role_permissions_permission_code_fkey"
            columns: ["permission_code"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "role_permissions_role_code_fkey"
            columns: ["role_code"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["code"]
          },
        ]
      }
      roles: {
        Row: {
          code: string
          created_at: string
          description: string | null
          is_system: boolean
          name: string
          session_timeout_minutes: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          is_system?: boolean
          name: string
          session_timeout_minutes?: number
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          is_system?: boolean
          name?: string
          session_timeout_minutes?: number
        }
        Relationships: []
      }
      sections: {
        Row: {
          code: string
          created_at: string
          deleted_at: string | null
          display_order: number
          id: string
          is_active: boolean
          kind: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          deleted_at?: string | null
          display_order?: number
          id?: string
          is_active?: boolean
          kind: string
          name: string
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          deleted_at?: string | null
          display_order?: number
          id?: string
          is_active?: boolean
          kind?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      shift_cash_treasury: {
        Row: {
          issued_je_id: string | null
          opening_float: number
          returned_float: number | null
          safe_deposit: number | null
          session_id: string
          settled_at: string | null
          settlement_je_id: string | null
        }
        ComputedFields: never
        Insert: {
          issued_je_id?: string | null
          opening_float: number
          returned_float?: number | null
          safe_deposit?: number | null
          session_id: string
          settled_at?: string | null
          settlement_je_id?: string | null
        }
        Update: {
          issued_je_id?: string | null
          opening_float?: number
          returned_float?: number | null
          safe_deposit?: number | null
          session_id?: string
          settled_at?: string | null
          settlement_je_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shift_cash_treasury_issued_je_id_fkey"
            columns: ["issued_je_id"]
            isOneToOne: true
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_cash_treasury_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: true
            referencedRelation: "pos_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_cash_treasury_settlement_je_id_fkey"
            columns: ["settlement_je_id"]
            isOneToOne: true
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_assistant_messages: {
        Row: {
          content: string
          context: Json | null
          conversation_id: string
          created_at: string
          id: string
          idempotency_key: string | null
          model: string | null
          outcome: string | null
          profile_id: string
          reply_to: string | null
          role: string
          route: string | null
          seq: number
          session_id: string
          usage: Json | null
        }
        ComputedFields: never
        Insert: {
          content: string
          context?: Json | null
          conversation_id: string
          created_at?: string
          id?: string
          idempotency_key?: string | null
          model?: string | null
          outcome?: string | null
          profile_id: string
          reply_to?: string | null
          role: string
          route?: string | null
          seq?: never
          session_id: string
          usage?: Json | null
        }
        Update: {
          content?: string
          context?: Json | null
          conversation_id?: string
          created_at?: string
          id?: string
          idempotency_key?: string | null
          model?: string | null
          outcome?: string | null
          profile_id?: string
          reply_to?: string | null
          role?: string
          route?: string | null
          seq?: never
          session_id?: string
          usage?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "staff_assistant_messages_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_assistant_messages_reply_to_fkey"
            columns: ["reply_to"]
            isOneToOne: true
            referencedRelation: "staff_assistant_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_declarations: {
        Row: {
          baseline_quantity: number
          declared_at: string
          declared_by: string
          display_withdrawal_applied: boolean
          id: string
          idempotency_key: string
          operation: string
          product_id: string
          quantity: number
          reason: string
          rejection_reason: string | null
          result: Json | null
          reviewed_at: string | null
          reviewed_by: string | null
          self_reviewed: boolean
          source: Database["public"]["Enums"]["stock_declaration_source"]
          status: string
          waste_reason: Database["public"]["Enums"]["waste_reason"] | null
        }
        ComputedFields: never
        Insert: {
          baseline_quantity: number
          declared_at?: string
          declared_by: string
          display_withdrawal_applied?: boolean
          id?: string
          idempotency_key: string
          operation: string
          product_id: string
          quantity: number
          reason: string
          rejection_reason?: string | null
          result?: Json | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          self_reviewed?: boolean
          source?: Database["public"]["Enums"]["stock_declaration_source"]
          status?: string
          waste_reason?: Database["public"]["Enums"]["waste_reason"] | null
        }
        Update: {
          baseline_quantity?: number
          declared_at?: string
          declared_by?: string
          display_withdrawal_applied?: boolean
          id?: string
          idempotency_key?: string
          operation?: string
          product_id?: string
          quantity?: number
          reason?: string
          rejection_reason?: string | null
          result?: Json | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          self_reviewed?: boolean
          source?: Database["public"]["Enums"]["stock_declaration_source"]
          status?: string
          waste_reason?: Database["public"]["Enums"]["waste_reason"] | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_declarations_declared_by_fkey"
            columns: ["declared_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_declarations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_declarations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_declarations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_declarations_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_lots: {
        Row: {
          batch_number: string | null
          created_at: string
          expires_at: string
          id: string
          idempotency_key: string | null
          location_id: string | null
          metadata: NonNullable<Json>
          product_id: string
          quantity: number
          received_at: string
          status: string
          unit: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          batch_number?: string | null
          created_at?: string
          expires_at: string
          id?: string
          idempotency_key?: string | null
          location_id?: string | null
          metadata?: NonNullable<Json>
          product_id: string
          quantity: number
          received_at?: string
          status?: string
          unit: string
          updated_at?: string
        }
        Update: {
          batch_number?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          idempotency_key?: string | null
          location_id?: string | null
          metadata?: NonNullable<Json>
          product_id?: string
          quantity?: number
          received_at?: string
          status?: string
          unit?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_lots_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_lots_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_lots_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          created_at: string
          created_by: string
          from_section_id: string | null
          id: string
          idempotency_key: string | null
          lot_id: string | null
          metadata: NonNullable<Json>
          movement_type: Database["public"]["Enums"]["movement_type"]
          product_id: string
          quantity: number
          reason: string | null
          reference_id: string | null
          reference_type: string
          supplier_id: string | null
          to_section_id: string | null
          unit: string
          unit_cost: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          from_section_id?: string | null
          id?: string
          idempotency_key?: string | null
          lot_id?: string | null
          metadata?: NonNullable<Json>
          movement_type: Database["public"]["Enums"]["movement_type"]
          product_id: string
          quantity: number
          reason?: string | null
          reference_id?: string | null
          reference_type: string
          supplier_id?: string | null
          to_section_id?: string | null
          unit: string
          unit_cost?: number | null
        }
        Update: {
          created_at?: string
          created_by?: string
          from_section_id?: string | null
          id?: string
          idempotency_key?: string | null
          lot_id?: string | null
          metadata?: NonNullable<Json>
          movement_type?: Database["public"]["Enums"]["movement_type"]
          product_id?: string
          quantity?: number
          reason?: string | null
          reference_id?: string | null
          reference_type?: string
          supplier_id?: string | null
          to_section_id?: string | null
          unit?: string
          unit_cost?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_from_section_id_fkey"
            columns: ["from_section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "stock_lots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_movements_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_to_section_id_fkey"
            columns: ["to_section_id"]
            isOneToOne: false
            referencedRelation: "sections"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          address: string | null
          code: string
          contact_email: string | null
          contact_phone: string | null
          created_at: string
          deleted_at: string | null
          id: string
          is_active: boolean
          name: string
          notes: string | null
          payment_terms_days: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          code: string
          contact_email?: string | null
          contact_phone?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          payment_terms_days?: number
          updated_at?: string
        }
        Update: {
          address?: string | null
          code?: string
          contact_email?: string | null
          contact_phone?: string | null
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          payment_terms_days?: number
          updated_at?: string
        }
        Relationships: []
      }
      table_sections: {
        Row: {
          created_at: string
          deleted_at: string | null
          id: string
          is_active: boolean
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_active?: boolean
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      tablet_order_idempotency_keys: {
        Row: {
          client_uuid: string
          created_at: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          client_uuid: string
          created_at?: string
          order_id: string
        }
        Update: {
          client_uuid?: string
          created_at?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tablet_order_idempotency_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tablet_order_idempotency_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      ui_invalidation_topics: {
        Row: {
          revision: string
          topic: string
        }
        ComputedFields: never
        Insert: {
          revision?: string
          topic: string
        }
        Update: {
          revision?: string
          topic?: string
        }
        Relationships: []
      }
      unit_conversions: {
        Row: {
          created_at: string
          factor: number
          from_unit: string
          notes: string | null
          to_unit: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          factor: number
          from_unit: string
          notes?: string | null
          to_unit: string
        }
        Update: {
          created_at?: string
          factor?: number
          from_unit?: string
          notes?: string | null
          to_unit?: string
        }
        Relationships: []
      }
      units: {
        Row: {
          code: string
          created_at: string
          dimension: string
          factor_to_canonical: number | null
          is_active: boolean
          label: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          dimension: string
          factor_to_canonical?: number | null
          is_active?: boolean
          label: string
          sort_order?: number
        }
        Update: {
          code?: string
          created_at?: string
          dimension?: string
          factor_to_canonical?: number | null
          is_active?: boolean
          label?: string
          sort_order?: number
        }
        Relationships: []
      }
      unpaid_order_cancel_keys: {
        Row: {
          actor_id: string
          created_at: string
          key: string
          order_id: string
          result: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          key: string
          order_id: string
          result: NonNullable<Json>
        }
        Update: {
          actor_id?: string
          created_at?: string
          key?: string
          order_id?: string
          result?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "unpaid_order_cancel_keys_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unpaid_order_cancel_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "unpaid_order_cancel_keys_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      user_permission_overrides: {
        Row: {
          expires_at: string | null
          granted_at: string
          granted_by: string | null
          is_granted: boolean
          permission_code: string
          reason: string
          user_profile_id: string
        }
        ComputedFields: never
        Insert: {
          expires_at?: string | null
          granted_at?: string
          granted_by?: string | null
          is_granted: boolean
          permission_code: string
          reason: string
          user_profile_id: string
        }
        Update: {
          expires_at?: string | null
          granted_at?: string
          granted_by?: string | null
          is_granted?: boolean
          permission_code?: string
          reason?: string
          user_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_permission_overrides_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_permission_overrides_permission_code_fkey"
            columns: ["permission_code"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "user_permission_overrides_user_profile_id_fkey"
            columns: ["user_profile_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_profiles: {
        Row: {
          auth_user_id: string | null
          created_at: string
          deleted_at: string | null
          employee_code: string
          failed_login_attempts: number
          full_name: string
          id: string
          is_active: boolean
          last_login_at: string | null
          locked_until: string | null
          pin_hash: string
          role_code: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id?: string | null
          created_at?: string
          deleted_at?: string | null
          employee_code: string
          failed_login_attempts?: number
          full_name: string
          id?: string
          is_active?: boolean
          last_login_at?: string | null
          locked_until?: string | null
          pin_hash: string
          role_code: string
          updated_at?: string
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string
          deleted_at?: string | null
          employee_code?: string
          failed_login_attempts?: number
          full_name?: string
          id?: string
          is_active?: boolean
          last_login_at?: string | null
          locked_until?: string | null
          pin_hash?: string
          role_code?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_profiles_role_code_fkey"
            columns: ["role_code"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["code"]
          },
        ]
      }
      user_sessions: {
        Row: {
          created_at: string
          device_type: string
          end_reason: string | null
          ended_at: string | null
          id: string
          ip_address: unknown
          last_activity_at: string
          permissions_snapshot: string[] | null
          session_timeout_minutes: number | null
          session_token_hash: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_type: string
          end_reason?: string | null
          ended_at?: string | null
          id?: string
          ip_address?: unknown
          last_activity_at?: string
          permissions_snapshot?: string[] | null
          session_timeout_minutes?: number | null
          session_token_hash: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          device_type?: string
          end_reason?: string | null
          ended_at?: string | null
          id?: string
          ip_address?: unknown
          last_activity_at?: string
          permissions_snapshot?: string[] | null
          session_timeout_minutes?: number | null
          session_token_hash?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      wifi_vouchers: {
        Row: {
          batch_label: string
          claimed_at: string | null
          code: string
          id: number
          imported_at: string
          order_id: string | null
          ssid: string
          valid_until: string
        }
        ComputedFields: never
        Insert: {
          batch_label: string
          claimed_at?: string | null
          code: string
          id?: never
          imported_at?: string
          order_id?: string | null
          ssid: string
          valid_until: string
        }
        Update: {
          batch_label?: string
          claimed_at?: string | null
          code?: string
          id?: never
          imported_at?: string
          order_id?: string | null
          ssid?: string
          valid_until?: string
        }
        Relationships: [
          {
            foreignKeyName: "wifi_vouchers_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wifi_vouchers_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "view_b2b_invoices"
            referencedColumns: ["invoice_id"]
          },
        ]
      }
      z_reports: {
        Row: {
          generated_at: string
          id: string
          pdf_storage_path: string | null
          shift_id: string
          signed_at: string | null
          signed_by: string | null
          snapshot: NonNullable<Json>
          status: Database["public"]["Enums"]["z_report_status"]
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          generated_at?: string
          id?: string
          pdf_storage_path?: string | null
          shift_id: string
          signed_at?: string | null
          signed_by?: string | null
          snapshot: NonNullable<Json>
          status?: Database["public"]["Enums"]["z_report_status"]
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          generated_at?: string
          id?: string
          pdf_storage_path?: string | null
          shift_id?: string
          signed_at?: string | null
          signed_by?: string | null
          snapshot?: NonNullable<Json>
          status?: Database["public"]["Enums"]["z_report_status"]
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "z_reports_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: true
            referencedRelation: "pos_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "z_reports_signed_by_fkey"
            columns: ["signed_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "z_reports_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "user_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      mv_stock_variance: {
        Row: {
          adjusted: number | null
          current_qty: number | null
          expected: number | null
          opened: number | null
          product_id: string | null
          product_name: string | null
          sku: string | null
          sold: number | null
          variance: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      pg_all_foreign_keys: {
        Row: {
          fk_columns: unknown[] | null
          fk_constraint_name: unknown
          fk_schema_name: unknown
          fk_table_name: unknown
          fk_table_oid: unknown
          is_deferrable: boolean | null
          is_deferred: boolean | null
          match_type: string | null
          on_delete: string | null
          on_update: string | null
          pk_columns: unknown[] | null
          pk_constraint_name: unknown
          pk_index_name: unknown
          pk_schema_name: unknown
          pk_table_name: unknown
          pk_table_oid: unknown
        }
        ComputedFields: never
        Relationships: []
      }
      tap_funky: {
        Row: {
          args: string | null
          is_definer: boolean | null
          is_strict: boolean | null
          is_visible: boolean | null
          kind: unknown
          langoid: unknown
          name: unknown
          oid: unknown
          owner: unknown
          returns: string | null
          returns_set: boolean | null
          schema: unknown
          volatility: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      view_ar_aging: {
        Row: {
          b2b_company_name: string | null
          bucket: string | null
          customer_id: string | null
          customer_name: string | null
          invoice_count: number | null
          max_age_days: number | null
          min_age_days: number | null
          total_outstanding: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      view_b2b_invoices: {
        Row: {
          age_days: number | null
          amount_paid: number | null
          b2b_company_name: string | null
          b2b_delivered_at: string | null
          customer_id: string | null
          customer_name: string | null
          invoice_date: string | null
          invoice_id: string | null
          invoice_number: string | null
          invoice_total: number | null
          is_unpaid: boolean | null
          order_number: string | null
          order_status: Database["public"]["Enums"]["order_status"] | null
          outstanding: number | null
          paid_at: string | null
          pickup_date: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      view_product_recipes: {
        Row: {
          created_at: string | null
          is_active: boolean | null
          material_cost_price: number | null
          material_current_stock: number | null
          material_id: string | null
          material_name: string | null
          material_sku: string | null
          material_unit: string | null
          notes: string | null
          product_id: string | null
          product_name: string | null
          product_sku: string | null
          product_unit: string | null
          quantity: number | null
          recipe_id: string | null
          unit: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "recipes_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "recipes_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipes_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "recipes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "mv_stock_variance"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "recipes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "view_recipe_products"
            referencedColumns: ["product_id"]
          },
        ]
      }
      view_recipe_products: {
        Row: {
          cost_price: number | null
          current_stock: number | null
          has_recipe: boolean | null
          leaf_ingredient_count: number | null
          name: string | null
          product_id: string | null
          sku: string | null
          unit: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      _apply_po_patch_v1: {
        Args: {
          p_audit_action: string
          p_audit_extra: Json
          p_patch: Json
          p_po_id: string
          p_profile: string
        }
        Returns: Json
      }
      _apply_store_credit_v1: {
        Args: {
          p_created_by: string
          p_customer_id: string
          p_delta: number
          p_expires_at: string
          p_idempotency_key?: string
          p_reference_id: string
          p_reference_type: string
          p_source: string
        }
        Returns: {
          balance_after: number
          ledger_id: string
        }[]
      }
      _assert_payment_gift_eligible_v1: {
        Args: { p_product_id: string }
        Returns: undefined
      }
      _assert_pos_credit_v1: {
        Args: { p_customer_id: string; p_due: number; p_order_id: string }
        Returns: undefined
      }
      _assert_pos_credit_v2: {
        Args: { p_customer_id: string; p_due: number; p_order_id: string }
        Returns: undefined
      }
      _assert_product_sellable_v1: {
        Args: { p_is_combo_component?: boolean; p_product_id: string }
        Returns: undefined
      }
      _b2b_order_request_fingerprint_v1: {
        Args: { p_customer_id: string; p_items: Json }
        Returns: string
      }
      _bank_actor: { Args: { p_permission: string }; Returns: string }
      _bank_audit: {
        Args: {
          p_action: string
          p_actor: string
          p_entity: string
          p_payload?: Json
        }
        Returns: undefined
      }
      _bank_gl_counterparty_v1: {
        Args: { p_reference_id: string; p_reference_type: string }
        Returns: {
          kind: string
          name: string
        }[]
      }
      _bank_gl_effective: {
        Args: {
          p_reference_id: string
          p_reference_type: string
          p_status: string
        }
        Returns: boolean
      }
      _bank_money: {
        Args: { p_nullable?: boolean; p_value: Json }
        Returns: number
      }
      _bank_remember: {
        Args: {
          p_actor: string
          p_key: string
          p_operation: string
          p_payload: Json
          p_result: Json
        }
        Returns: Json
      }
      _bank_replay: {
        Args: {
          p_actor: string
          p_key: string
          p_operation: string
          p_payload: Json
        }
        Returns: Json
      }
      _bank_source_integrity: {
        Args: { p_reconciliation_id: string }
        Returns: Json
      }
      _build_zreport_snapshot: { Args: { p_shift_id: string }; Returns: Json }
      _calculate_recipe_cost_walk: {
        Args: {
          p_current_depth: number
          p_max_depth: number
          p_path: string[]
          p_product_id: string
        }
        Returns: Json
      }
      _cleanup: { Args: Record<PropertyKey, never>; Returns: boolean }
      _combo_groups_assignable_v1: {
        Args: { p_combo_product_id: string; p_pieces: string[] }
        Returns: boolean
      }
      _contract_on: { Args: { "": string }; Returns: unknown }
      _controls_attach_explanations_v1: {
        Args: { p_day: string; p_findings: Json }
        Returns: Json
      }
      _controls_owner_v1: { Args: Record<PropertyKey, never>; Returns: string }
      _create_cash_import_expense_v2: {
        Args: { p_entry: Json; p_je: string; p_profile: string }
        Returns: string
      }
      _create_fixed_assets_from_expense_v1: {
        Args: { p_actor: string; p_expense_id: string }
        Returns: number
      }
      _current_profile_id: { Args: Record<PropertyKey, never>; Returns: string }
      _currtest: { Args: Record<PropertyKey, never>; Returns: number }
      _dashboard_cash_on_hand_v3: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      _dashboard_cost_mtd_v3: {
        Args: { p_today: string; p_tz: string }
        Returns: Json
      }
      _dashboard_hourly_v2: {
        Args: { p_today: string; p_tz: string }
        Returns: Json
      }
      _dashboard_kpis_v3: {
        Args: { p_today: string; p_tz: string }
        Returns: Json
      }
      _dashboard_revenue_series_v2: {
        Args: { p_today: string; p_tz: string }
        Returns: Json
      }
      _dashboard_share_payments_v4: {
        Args: { p_today: string; p_tz: string }
        Returns: Json
      }
      _db_privs: { Args: Record<PropertyKey, never>; Returns: unknown[] }
      _delight_sale_source_v1: {
        Args: { p_combo_id: string; p_component_id: string }
        Returns: string
      }
      _emit_expense_je: { Args: { p_expense_id: string }; Returns: string }
      _emit_shift_cash_transfer_v1: {
        Args: {
          p_actor: string
          p_date: string
          p_kind: string
          p_lines: Json
          p_session: string
        }
        Returns: string
      }
      _enqueue_notification_system_v1: {
        Args: {
          p_idempotency_key?: string
          p_recipient: string
          p_template_code: string
          p_variables?: Json
        }
        Returns: string
      }
      _expense_settlement_mapping_key: {
        Args: { p_method: string }
        Returns: string
      }
      _extensions: { Args: Record<PropertyKey, never>; Returns: unknown[] }
      _fixed_asset_account_key_v1: {
        Args: { p_type: Database["public"]["Enums"]["fixed_asset_type"] }
        Returns: string
      }
      _fixed_asset_life_months_v1: {
        Args: { p_group: Database["public"]["Enums"]["fixed_asset_tax_group"] }
        Returns: number
      }
      _fixed_asset_month_amount_v1: {
        Args: { p_cost: number; p_index: number; p_life: number }
        Returns: number
      }
      _fixed_asset_month_index_v1: {
        Args: { p_in_service: string; p_month: string }
        Returns: number
      }
      _get: { Args: { "": string }; Returns: number }
      _get_latest: { Args: { "": string }; Returns: number[] }
      _get_note: { Args: { "": string }; Returns: string }
      _historical_import_actor_v1: { Args: { p_kind: string }; Returns: string }
      _historical_import_context_v1: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      _historical_import_date_v1: { Args: { p_value: Json }; Returns: string }
      _historical_import_document_v2: {
        Args: { p_accounts: Json; p_plan: Json; p_run: string; p_source: Json }
        Returns: string
      }
      _historical_import_envelope_errors_v1: {
        Args: { p_payload: Json }
        Returns: Json
      }
      _historical_import_financial_choices_v1: {
        Args: { p_addon_choices: Json; p_choices: Json; p_product: string }
        Returns: Json
      }
      _historical_import_hash_v1: { Args: { p_value: Json }; Returns: string }
      _historical_import_je_v1: {
        Args: {
          p_date: string
          p_description: string
          p_lines: Json
          p_reference_id: string
          p_reference_type: string
        }
        Returns: string
      }
      _historical_import_modifier_plan_v1: {
        Args: {
          p_addon: number
          p_addon_choices: Json
          p_addon_reconciled: boolean
          p_choices: Json
          p_product_id: string
          p_quantity: number
        }
        Returns: Json
      }
      _historical_import_number_v1: {
        Args: { p_scale?: number; p_value: Json }
        Returns: number
      }
      _historical_import_payment_v2: {
        Args: { p_plan: Json; p_run: string; p_source: Json }
        Returns: string
      }
      _historical_import_plan_v4: { Args: { p_payload: Json }; Returns: Json }
      _historical_import_signed_number_v1: {
        Args: { p_value: Json }
        Returns: number
      }
      _historical_import_timestamp_v1: {
        Args: { p_date: string; p_precision: string; p_value: Json }
        Returns: string
      }
      _historical_import_unit_price_v1: {
        Args: { p_value: Json }
        Returns: number
      }
      _imported_before_invoice_cutoff_v1: {
        Args: { p_id: string; p_kind: string }
        Returns: boolean
      }
      _insert_fixed_asset_v1: {
        Args: {
          p_actor: string
          p_cost: number
          p_expense_id: string
          p_group: Database["public"]["Enums"]["fixed_asset_tax_group"]
          p_idempotency_key: string
          p_in_service_date: string
          p_name: string
          p_opening_accumulated: number
          p_opening_as_of: string
          p_origin: Database["public"]["Enums"]["fixed_asset_origin"]
          p_type: Database["public"]["Enums"]["fixed_asset_type"]
          p_unit_index: number
        }
        Returns: string
      }
      _is_verbose: { Args: Record<PropertyKey, never>; Returns: boolean }
      _kitchen_assert_section_v1: {
        Args: { p_section_id: string }
        Returns: string
      }
      _kitchen_context_v1: {
        Args: { p_product_id?: string; p_section_id: string }
        Returns: boolean
      }
      _kitchen_profile_v1: { Args: Record<PropertyKey, never>; Returns: string }
      _loyalty_before_card_v1: { Args: { p_at: string }; Returns: boolean }
      _loyalty_eligible_amount_v1: {
        Args: { p_order_id: string }
        Returns: number
      }
      _loyalty_points_for_order_v1: {
        Args: { p_order_id: string }
        Returns: number
      }
      _loyalty_points_per_voucher_v1: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      _loyalty_redemption_value_v1: {
        Args: { p_points: number }
        Returns: number
      }
      _next_b2b_invoice_number_v1: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      _notif_substitute: {
        Args: { p_source: string; p_vars: Json }
        Returns: string
      }
      _payment_gift_items_v1: {
        Args: { p_evaluation: Json; p_promotions: Json }
        Returns: Json
      }
      _payment_invoice_valid_v1: {
        Args: { p_bucket: string; p_path: string; p_prefix: string }
        Returns: boolean
      }
      _pb1_split_v1: {
        Args: { p_items_total: number }
        Returns: {
          subtotal: number
          tax_amount: number
          total: number
        }[]
      }
      _pct_change: {
        Args: { p_current: number; p_previous: number }
        Returns: number
      }
      _phone_national_digits_v2: { Args: { p_phone: string }; Returns: string }
      _po_content_fingerprint_v1: { Args: { p_po_id: string }; Returns: string }
      _po_cost_allocation_v1: {
        Args: { p_po_id: string }
        Returns: {
          discount_share: number
          fee_share: number
          line_discount: number
          line_gross: number
          line_net: number
          line_total: number
          po_item_id: string
          vat_share: number
        }[]
      }
      _po_invoice_check_actor_v1: {
        Args: { p_session_id: string }
        Returns: {
          auth_user_id: string
          can_edit: boolean
          profile_id: string
        }[]
      }
      _po_invoice_check_result_v1: {
        Args: { p_check_id: string }
        Returns: Json
      }
      _po_invoice_illegible_v1: { Args: { p_po_id: string }; Returns: boolean }
      _po_invoice_verification_v1: { Args: { p_po_id: string }; Returns: Json }
      _pos_order_snapshot_data_v1: {
        Args: { p_order_id: string }
        Returns: Json
      }
      _post_fixed_asset_depreciation_v1: {
        Args: { p_actor: string; p_asset_id: string; p_through_month: string }
        Returns: Json
      }
      _post_pos_outstanding_v1: {
        Args: { p_actor: string; p_order_id: string }
        Returns: undefined
      }
      _post_pos_outstanding_v2: {
        Args: { p_actor: string; p_order_id: string }
        Returns: undefined
      }
      _post_pos_outstanding_v3: {
        Args: { p_actor: string; p_order_id: string }
        Returns: undefined
      }
      _prokind: { Args: { p_oid: unknown }; Returns: unknown }
      _query: { Args: { "": string }; Returns: string }
      _read_expense_creation_v1: {
        Args: { p_key: string; p_profile: string }
        Returns: string
      }
      _read_expense_receipt_v1: {
        Args: {
          p_actor: string
          p_expense: string
          p_key: string
          p_request: Json
        }
        Returns: Json
      }
      _read_loyalty_operation_v1: {
        Args: {
          p_actor: string
          p_customer: string
          p_key: string
          p_operation: string
          p_payload: Json
        }
        Returns: Json
      }
      _recalc_order_totals: { Args: { p_order_id: string }; Returns: undefined }
      _receive_pos_outstanding_v1: {
        Args: {
          p_actor: string
          p_customer_id: string
          p_defer: boolean
          p_key: string
          p_order_id: string
          p_payments: Json
        }
        Returns: Json
      }
      _record_cancel_waste_stock_v1: {
        Args: {
          p_created_by: string
          p_order_id: string
          p_order_item_id: string
          p_product_id: string
          p_quantity: number
          p_reason: string
          p_unit?: string
        }
        Returns: undefined
      }
      _record_order_item_waste_v2: {
        Args: {
          p_combo_components: Json
          p_created_by: string
          p_order_id: string
          p_order_item_id: string
          p_product_id: string
          p_reason: string
          p_waste_qty: number
        }
        Returns: undefined
      }
      _record_po_payment_internal: {
        Args: {
          p_actor: string
          p_amount: number
          p_idempotency_key: string
          p_method: string
          p_po_id: string
          p_reference: string
        }
        Returns: Json
      }
      _record_po_payment_internal_v2: {
        Args: {
          p_actor: string
          p_amount: number
          p_idempotency_key: string
          p_method: string
          p_paid_at: string
          p_payment_group_id: string
          p_po_id: string
          p_reference: string
        }
        Returns: Json
      }
      _record_sale_stock_v1: {
        Args: {
          p_allow_negative?: boolean
          p_created_by: string
          p_movement_type?: Database["public"]["Enums"]["movement_type"]
          p_product_id: string
          p_quantity: number
          p_reason: string
          p_reference_id: string
          p_reference_type?: string
          p_unit?: string
        }
        Returns: undefined
      }
      _record_sale_stock_v2: {
        Args: {
          p_allow_negative?: boolean
          p_created_by: string
          p_display_source?: string
          p_movement_type?: Database["public"]["Enums"]["movement_type"]
          p_offline_replay?: boolean
          p_product_id: string
          p_quantity: number
          p_reason: string
          p_reference_id: string
          p_reference_type?: string
          p_unit?: string
        }
        Returns: undefined
      }
      _refine_vol: { Args: { "": string }; Returns: string }
      _refresh_recipe_margin: {
        Args: { p_cost: number; p_product_id: string }
        Returns: undefined
      }
      _resolve_b2b_line_price_v1: {
        Args: { p_customer_id: string; p_product_id: string }
        Returns: number
      }
      _resolve_combo_modifier_ingredients_v1: {
        Args: { p_components: Json; p_line_qty: number }
        Returns: Json
      }
      _resolve_combo_price_v1: {
        Args: { p_combo_product_id: string; p_components: Json }
        Returns: number
      }
      _resolve_dispatch_stations_v1: {
        Args: { p_product_id: string }
        Returns: string[]
      }
      _resolve_line_price_v2: {
        Args: {
          p_combo: boolean
          p_customer_id: string
          p_is_gift: boolean
          p_modifiers: Json
          p_product_id: string
          p_quantity: number
        }
        Returns: {
          line_subtotal: number
          modifiers_resolved: Json
          modifiers_total: number
          unit_price: number
        }[]
      }
      _resolve_modifier_ingredients_v1: {
        Args: { p_line_qty: number; p_modifiers: Json; p_product_id: string }
        Returns: Json
      }
      _resolve_order_recipe_restoration_v1: {
        Args: {
          p_max_depth?: number
          p_order_id: string
          p_product_id: string
          p_qty: number
        }
        Returns: {
          product_id: string
          qty_base: number
          unit: string
        }[]
      }
      _resolve_recipe_consumption_legacy_v1: {
        Args: { p_max_depth?: number; p_product_id: string; p_qty: number }
        Returns: {
          product_id: string
          qty_base: number
          unit: string
        }[]
      }
      _resolve_recipe_consumption_v2: {
        Args: { p_max_depth?: number; p_product_id: string; p_qty: number }
        Returns: {
          product_id: string
          qty_base: number
          unit: string
        }[]
      }
      _restore_sale_stock_v1: {
        Args: {
          p_created_by: string
          p_display_reference_id?: string
          p_movement_type?: Database["public"]["Enums"]["movement_type"]
          p_product_id: string
          p_quantity: number
          p_reason: string
          p_reference_id: string
          p_reference_type?: string
          p_unit?: string
        }
        Returns: undefined
      }
      _retval: { Args: { "": string }; Returns: string }
      _reverse_shift_journal_entry_v1: {
        Args: {
          p_actor: string
          p_description: string
          p_je_id: string
          p_metadata: Json
        }
        Returns: string
      }
      _revoke_user_sessions_v1: {
        Args: { p_profile_id: string }
        Returns: number
      }
      _sale_payment_mapping_key_v1: {
        Args: { p_method: string }
        Returns: string
      }
      _snapshot_recipe_and_refresh_cost: {
        Args: { p_change_note: string; p_product_id: string; p_profile: string }
        Returns: string
      }
      _snapshot_recipe_version: {
        Args: { p_change_note: string; p_product_id: string; p_profile: string }
        Returns: string
      }
      _split_pro_rata_v1: {
        Args: { p_amount: number; p_weights: number[] }
        Returns: number[]
      }
      _staff_assistant_context_v1: {
        Args: {
          p_auth: string
          p_entity_id: string
          p_entity_type: string
          p_profile: string
        }
        Returns: Json
      }
      _staff_assistant_owner_gate_v1: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      _stock_inventory_mapping_key_v1: {
        Args: { p_product_id: string }
        Returns: string
      }
      _table_privs: { Args: Record<PropertyKey, never>; Returns: unknown[] }
      _temptypes: { Args: { "": string }; Returns: string }
      _todo: { Args: Record<PropertyKey, never>; Returns: string }
      _try_complete_order_v1: {
        Args: { p_order_id: string }
        Returns: undefined
      }
      _try_convert_quantity: {
        Args: { p_from: string; p_qty: number; p_to: string }
        Returns: number
      }
      _verify_pin_with_lockout: {
        Args: { p_pin: string; p_user_id: string }
        Returns: boolean
      }
      _verify_second_approver_v1: {
        Args: {
          p_approver_id: string
          p_approver_pin: string
          p_caller_profile: string
          p_permission: string
        }
        Returns: boolean
      }
      activate_display_count_v2: {
        Args: { p_business_day: string }
        Returns: Json
      }
      add_display_stock_v4: {
        Args: {
          p_idempotency_key?: string
          p_product_id: string
          p_quantity: number
          p_reason?: string
        }
        Returns: Json
      }
      add_display_stock_v5: {
        Args: {
          p_idempotency_key?: string
          p_product_id: string
          p_quantity: number
          p_reason?: string
        }
        Returns: Json
      }
      add_opname_item_v4: {
        Args: { p_count_id: string; p_notes?: string; p_product_id: string }
        Returns: Json
      }
      add_order_item_extras_v1: {
        Args: { p_extras: Json; p_idempotency_key: string; p_order_id: string }
        Returns: Json
      }
      add_order_item_v6: {
        Args: {
          p_idempotency_key: string
          p_modifiers: Json
          p_order_id: string
          p_product_id: string
          p_qty: number
        }
        Returns: Json
      }
      adjust_b2b_balance_v5: {
        Args: {
          p_approver_id?: string
          p_approver_pin?: string
          p_customer_id: string
          p_delta: number
          p_idempotency_key?: string
          p_manager_pin: string
          p_reason: string
        }
        Returns: Json
      }
      adjust_display_stock_v6: {
        Args: {
          p_idempotency_key?: string
          p_new_qty: number
          p_product_id: string
          p_reason: string
        }
        Returns: Json
      }
      adjust_display_stock_v7: {
        Args: {
          p_idempotency_key?: string
          p_new_qty: number
          p_product_id: string
          p_reason: string
        }
        Returns: Json
      }
      adjust_loyalty_points_v4: {
        Args: {
          p_authorization_id?: string
          p_customer_id: string
          p_delta: number
          p_idempotency_key: string
          p_reason: string
        }
        Returns: Json
      }
      adjust_stock_v5: {
        Args: {
          p_idempotency_key?: string
          p_new_qty: number
          p_product_id: string
          p_reason: string
        }
        Returns: Json
      }
      apply_cash_journal_import_v4: {
        Args: { p_manager_pin: string; p_payload: Json; p_preview_hash: string }
        Returns: Json
      }
      apply_historical_import_v5: {
        Args: { p_client_key: string; p_payload: Json; p_preview_hash: string }
        Returns: Json
      }
      approve_expense_v5: {
        Args: { p_expense_id: string; p_manager_pin: string }
        Returns: Json
      }
      approve_stock_declaration_v6: {
        Args: { p_declaration_id: string }
        Returns: Json
      }
      assert_business_days_visible_v2: {
        Args: { p_end: string; p_start: string }
        Returns: undefined
      }
      assert_statements_visible_v1: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      assert_stock_visible_v1: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      attach_tab_customer_v4: {
        Args: { p_customer_id: string; p_order_id: string }
        Returns: Json
      }
      authenticate_display_device_v1: {
        Args: {
          p_device_id?: string
          p_pairing_hash?: string
          p_secret_hash: string
        }
        Returns: Json
      }
      authenticate_lan_device_v1: {
        Args: {
          p_device_id?: string
          p_pairing_hash?: string
          p_secret_hash: string
        }
        Returns: Json
      }
      authorize_expense_receipt_download_v1: {
        Args: { p_expense_id: string; p_session_id: string }
        Returns: string
      }
      authorize_po_invoice_download_v1: {
        Args: { p_po_id: string; p_session_id: string }
        Returns: string
      }
      bank_reconciliation_balances_v2: {
        Args: {
          p_closing_balance: number
          p_idempotency_key: string
          p_opening_balance: number
          p_reconciliation_id: string
        }
        Returns: Json
      }
      bank_reconciliation_catalog_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      bank_reconciliation_clearing_days_v1: {
        Args: { p_reconciliation_id: string }
        Returns: Json
      }
      bank_reconciliation_clearing_v3: {
        Args: {
          p_after?: string
          p_limit?: number
          p_reconciliation_id: string
        }
        Returns: Json
      }
      bank_reconciliation_detail_v4: {
        Args: {
          p_bank_after?: number
          p_gl_after?: string
          p_limit?: number
          p_outside_days?: number
          p_reconciliation_id: string
        }
        Returns: Json
      }
      bank_reconciliation_finalize_v5: {
        Args: {
          p_idempotency_key: string
          p_reconciliation_id: string
          p_transit: Json
        }
        Returns: Json
      }
      bank_reconciliation_import_v2: {
        Args: {
          p_confirm?: boolean
          p_idempotency_key: string
          p_payload: Json
        }
        Returns: Json
      }
      bank_reconciliation_list_v1: {
        Args: { p_account_id?: string; p_before?: string; p_limit?: number }
        Returns: Json
      }
      bank_reconciliation_match_v3: {
        Args: {
          p_bank_line_ids: string[]
          p_gl_line_ids: string[]
          p_idempotency_key: string
          p_reconciliation_id: string
        }
        Returns: Json
      }
      bank_reconciliation_post_v9: {
        Args: {
          p_bank_gl_line_ids?: string[]
          p_bank_line_ids: string[]
          p_clearing_line_ids: string[]
          p_counter_account_id: string
          p_description: string
          p_entry_date: string
          p_fee_amount: number
          p_idempotency_key: string
          p_kind?: string
          p_manager_pin: string
          p_reconciliation_id: string
          p_unrecorded_sale?: number
        }
        Returns: Json
      }
      bank_reconciliation_reverse_entry_v1: {
        Args: {
          p_entry_id: string
          p_idempotency_key: string
          p_manager_pin: string
          p_reason: string
        }
        Returns: Json
      }
      bank_reconciliation_suggestions_v2: {
        Args: {
          p_after?: number
          p_limit?: number
          p_reconciliation_id: string
        }
        Returns: Json
      }
      bank_reconciliation_unmatch_v2: {
        Args: {
          p_idempotency_key: string
          p_match_id: string
          p_reason: string
        }
        Returns: Json
      }
      begin_po_invoice_check_v1: {
        Args: {
          p_idempotency_key: string
          p_po_id: string
          p_session_id: string
        }
        Returns: Json
      }
      begin_staff_assistant_turn_v1: {
        Args: {
          p_client_context: Json
          p_conversation_id: string
          p_entity_id: string
          p_entity_type: string
          p_idempotency_key: string
          p_question: string
          p_route: string
          p_session_id: string
        }
        Returns: Json
      }
      calculate_pb1_payable_v6: {
        Args: { p_period_end: string; p_period_start: string }
        Returns: Json
      }
      calculate_recipe_cost_v1: {
        Args: { p_max_depth?: number; p_product_id: string }
        Returns: Json
      }
      can_upload_expense_invoice_v1: {
        Args: { p_expense_id: string }
        Returns: boolean
      }
      can_upload_po_invoice_v3: { Args: { p_po_id: string }; Returns: boolean }
      can_view_business_day_v2: { Args: { p_day: string }; Returns: boolean }
      can_view_financial_entry_v2: {
        Args: { p_detail?: boolean; p_entry_id: string }
        Returns: boolean
      }
      can_view_financial_shift_v1: {
        Args: { p_session_id: string }
        Returns: boolean
      }
      can_view_order_v2: { Args: { p_order_id: string }; Returns: boolean }
      can_view_sales_day_v1: { Args: { p_day: string }; Returns: boolean }
      can_view_statements_v1: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_view_stock_v1: { Args: Record<PropertyKey, never>; Returns: boolean }
      can_view_stock_v2: { Args: Record<PropertyKey, never>; Returns: boolean }
      cancel_b2b_order_v7: {
        Args: {
          p_idempotency_key?: string
          p_manager_pin: string
          p_order_id: string
          p_reason: string
        }
        Returns: Json
      }
      cancel_goods_receipt_v1: {
        Args: { p_grn_id: string; p_idempotency_key?: string; p_reason: string }
        Returns: Json
      }
      cancel_opname_v1: {
        Args: { p_count_id: string; p_reason: string }
        Returns: Json
      }
      cancel_order_item_rpc_v7: {
        Args: {
          p_acting_auth_user_id: string
          p_authorized_by: string
          p_idempotency_key?: string
          p_order_item_id: string
          p_reason: string
          p_waste_qty?: number
        }
        Returns: Json
      }
      cancel_purchase_order_v2: {
        Args: { p_po_id: string; p_reason: string }
        Returns: Json
      }
      cancel_unpaid_order_v2: {
        Args: {
          p_acting_auth_user_id: string
          p_authorized_by: string
          p_expected_items: Json
          p_expected_updated_at: string
          p_idempotency_key: string
          p_losses: Json
          p_order_id: string
          p_reason: string
        }
        Returns: Json
      }
      change_user_pin_v1: {
        Args: {
          p_actor_id: string
          p_current_pin?: string
          p_new_pin: string
          p_user_id: string
        }
        Returns: Json
      }
      check_b2b_stock_availability_v1: {
        Args: { p_items: Json }
        Returns: Json
      }
      check_fiscal_period_open: { Args: { p_date: string }; Returns: undefined }
      claim_wifi_voucher_v1: { Args: { p_order_id: string }; Returns: Json }
      close_cancelled_tablet_order_v1: {
        Args: { p_order_id: string; p_reason?: string }
        Returns: {
          b2b_delivered_at: string | null
          b2b_stock_consumed_at: string | null
          created_at: string
          created_via: string
          customer_id: string | null
          discount_amount: number
          discount_authorized_by: string | null
          discount_reason: string | null
          discount_type: string | null
          discount_value: number | null
          financial_import_document_id: string | null
          id: string
          idempotency_key: string | null
          import_reference: string | null
          invoice_number: string | null
          is_held: boolean
          is_historical_import: boolean
          loyalty_points_earned: number
          loyalty_points_redeemed: number
          loyalty_redemption_amount: number
          notes: string | null
          order_number: string
          order_type: Database["public"]["Enums"]["order_type"]
          outstanding_at: string | null
          paid_at: string | null
          pickup_date: string | null
          promotion_total: number
          recipe_consumption_revision: number | null
          sent_to_kitchen_at: string | null
          served_by: string | null
          session_id: string | null
          status: Database["public"]["Enums"]["order_status"]
          subtotal: number
          table_number: string | null
          tax_amount: number
          total: number
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
          waiter_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      close_fiscal_period_v4: {
        Args: {
          p_lock?: boolean
          p_manager_pin: string
          p_period_id: string
          p_reason?: string
        }
        Returns: Json
      }
      close_fiscal_year_v4: {
        Args: { p_fiscal_year: number; p_manager_pin: string }
        Returns: Json
      }
      close_shift_v10: {
        Args: {
          p_approver_id?: string
          p_counted_card?: number
          p_counted_cash: number
          p_counted_qris?: number
          p_denominations?: Json
          p_idempotency_key?: string
          p_manager_pin?: string
          p_notes?: string
          p_session_id: string
        }
        Returns: Json
      }
      close_shift_v11: {
        Args: {
          p_approver_id?: string
          p_counted_card?: number
          p_counted_cash: number
          p_counted_qris?: number
          p_denominations?: Json
          p_idempotency_key?: string
          p_manager_pin?: string
          p_notes?: string
          p_session_id: string
        }
        Returns: Json
      }
      close_shift_v12: {
        Args: {
          p_approver_id?: string
          p_counted_card?: number
          p_counted_cash: number
          p_counted_qris?: number
          p_denominations?: Json
          p_idempotency_key?: string
          p_manager_pin?: string
          p_notes?: string
          p_session_id: string
        }
        Returns: Json
      }
      close_shift_v13: {
        Args: {
          p_approver_id?: string
          p_counted_card?: number
          p_counted_cash: number
          p_counted_qris?: number
          p_denominations?: Json
          p_idempotency_key?: string
          p_manager_pin?: string
          p_notes?: string
          p_session_id: string
        }
        Returns: Json
      }
      close_shift_v15: {
        Args: {
          p_approver_id?: string
          p_counted_card?: number
          p_counted_cash: number
          p_counted_qris?: number
          p_denominations?: Json
          p_idempotency_key?: string
          p_manager_pin?: string
          p_notes?: string
          p_session_id: string
        }
        Returns: Json
      }
      close_shift_v16: {
        Args: {
          p_approver_id?: string
          p_counted_card?: number
          p_counted_cash: number
          p_counted_qris?: number
          p_denominations?: Json
          p_idempotency_key?: string
          p_manager_pin?: string
          p_notes?: string
          p_session_id: string
        }
        Returns: Json
      }
      close_shift_v17: {
        Args: {
          p_approver_id?: string
          p_counted_card?: number
          p_counted_cash: number
          p_counted_qris?: number
          p_denominations?: Json
          p_idempotency_key?: string
          p_manager_pin?: string
          p_notes?: string
          p_session_id: string
        }
        Returns: Json
      }
      col_is_null:
        | {
            Args: {
              column_name: unknown
              description?: string
              schema_name: unknown
              table_name: unknown
            }
            Returns: string
          }
        | {
            Args: {
              column_name: unknown
              description?: string
              table_name: unknown
            }
            Returns: string
          }
      col_not_null:
        | {
            Args: {
              column_name: unknown
              description?: string
              schema_name: unknown
              table_name: unknown
            }
            Returns: string
          }
        | {
            Args: {
              column_name: unknown
              description?: string
              table_name: unknown
            }
            Returns: string
          }
      complete_order_with_payment_v33: {
        Args: {
          p_customer_id?: string
          p_discount_amount?: number
          p_discount_auth_id?: string
          p_discount_authorized_by?: string
          p_discount_reason?: string
          p_discount_type?: string
          p_discount_value?: number
          p_idempotency_key?: string
          p_items: Json
          p_loyalty_points_redeemed?: number
          p_order_type: Database["public"]["Enums"]["order_type"]
          p_payment?: Json
          p_payments?: Json
          p_promotions?: Json
          p_session_id: string
          p_source_code?: string
          p_table_number?: string
        }
        Returns: Json
      }
      control_explanation_remove_v1: {
        Args: { p_id: string }
        Returns: boolean
      }
      control_explanation_set_v1: {
        Args: { p_business_day?: string; p_control_key: string; p_note: string }
        Returns: string
      }
      controls_conforming_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      controls_daily_v2: { Args: { p_day?: string }; Returns: Json }
      controls_weekly_v1: { Args: { p_end?: string }; Returns: Json }
      convert_baker_recipe_to_absolute_v1: {
        Args: { p_product_id: string; p_target_flour_qty: number }
        Returns: Json
      }
      convert_loyalty_to_store_credit_v3: {
        Args: {
          p_customer_id: string
          p_idempotency_key: string
          p_points: number
        }
        Returns: Json
      }
      convert_parent_to_standalone_v2: {
        Args: { p_parent_id: string }
        Returns: string
      }
      convert_product_to_parent_v2: {
        Args: {
          p_first_variant_label: string
          p_first_variant_name?: string
          p_product_id: string
          p_variant_axis: Database["public"]["Enums"]["variant_axis_type"]
        }
        Returns: string
      }
      convert_quantity: {
        Args: { p_from_unit: string; p_qty: number; p_to_unit: string }
        Returns: number
      }
      correct_display_day_count_v2: {
        Args: {
          p_closing_id: string
          p_counts: Json
          p_idempotency_key: string
          p_reason: string
        }
        Returns: Json
      }
      correct_display_day_count_v3: {
        Args: {
          p_closing_id: string
          p_counts: Json
          p_idempotency_key: string
          p_reason: string
        }
        Returns: Json
      }
      correct_display_day_count_v4: {
        Args: {
          p_closing_id: string
          p_counts: Json
          p_idempotency_key: string
          p_reason: string
        }
        Returns: Json
      }
      correct_order_payment_method_v1: {
        Args: {
          p_idempotency_key: string
          p_manager_pin: string
          p_new_method: Database["public"]["Enums"]["payment_method"]
          p_payment_id: string
          p_reason: string
        }
        Returns: Json
      }
      create_b2b_order_v12: {
        Args: {
          p_customer_id: string
          p_delivery_date?: string
          p_idempotency_key?: string
          p_items: Json
          p_notes?: string
        }
        Returns: Json
      }
      create_category_v2: { Args: { p_payload: Json }; Returns: Json }
      create_customer_category_v1: {
        Args: {
          p_color: string
          p_discount_percentage: number
          p_icon: string
          p_is_default: boolean
          p_loyalty_enabled: boolean
          p_name: string
          p_points_multiplier: number
          p_price_modifier_type: Database["public"]["Enums"]["price_modifier_type"]
          p_slug: string
        }
        Returns: {
          color: string | null
          created_at: string
          deleted_at: string | null
          discount_percentage: number
          icon: string | null
          id: string
          is_active: boolean
          is_default: boolean
          loyalty_enabled: boolean
          name: string
          points_multiplier: number
          price_modifier_type: Database["public"]["Enums"]["price_modifier_type"]
          slug: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "customer_categories"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_customer_v3: {
        Args: {
          p_customer_type?: Database["public"]["Enums"]["customer_type"]
          p_email?: string
          p_name: string
          p_phone?: string
        }
        Returns: {
          category: Json
          category_id: string
          created_at: string
          customer_type: Database["public"]["Enums"]["customer_type"]
          deleted_at: string
          email: string
          id: string
          last_visit_at: string
          lifetime_points: number
          loyalty_points: number
          name: string
          phone: string
          total_spent: number
          total_visits: number
          updated_at: string
        }[]
      }
      create_expense_category_v1: {
        Args: {
          p_account_id: string
          p_code: string
          p_description?: string
          p_is_active?: boolean
          p_name: string
        }
        Returns: string
      }
      create_expense_v4: {
        Args: {
          p_amount: number
          p_category_id: string
          p_description: string
          p_expense_date: string
          p_expense_term_id?: string
          p_idempotency_key?: string
          p_payment_method: string
          p_receipt_url?: string
          p_remarks?: string
          p_vat_amount?: number
          p_vendor_name?: string
        }
        Returns: string
      }
      create_manual_je_v2: {
        Args: {
          p_description: string
          p_entry_date: string
          p_lines: Json
          p_manager_pin: string
        }
        Returns: Json
      }
      create_manual_je_v3: {
        Args: {
          p_approver_id?: string
          p_approver_pin?: string
          p_description: string
          p_entry_date: string
          p_lines: Json
          p_manager_pin: string
        }
        Returns: Json
      }
      create_opname_v3: {
        Args: {
          p_business_day?: string
          p_idempotency_key?: string
          p_notes?: string
        }
        Returns: Json
      }
      create_pos_events_partition_v2: {
        Args: { p_month: string }
        Returns: string
      }
      create_product_v5: { Args: { p_payload: Json }; Returns: Json }
      create_purchase_order_v4: {
        Args: {
          p_delivery_fee?: number
          p_discount_amount?: number
          p_expected_date?: string
          p_idempotency_key?: string
          p_items: Json
          p_notes?: string
          p_order_date?: string
          p_payment_terms?: string
          p_supplier_id: string
          p_vat_rate?: number
        }
        Returns: Json
      }
      create_restaurant_table_v1: {
        Args: {
          p_name: string
          p_seats: number
          p_section_id: string
          p_sort_order: number
        }
        Returns: {
          created_at: string
          deleted_at: string | null
          grid_x: number | null
          grid_y: number | null
          id: string
          is_active: boolean
          name: string
          seats: number
          section_id: string | null
          sort_order: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "restaurant_tables"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_role_v1: {
        Args: {
          p_clone_from?: string
          p_code: string
          p_description?: string
          p_name: string
          p_session_timeout_minutes?: number
        }
        Returns: string
      }
      create_table_section_v1: {
        Args: { p_name: string; p_sort_order: number }
        Returns: {
          created_at: string
          deleted_at: string | null
          id: string
          is_active: boolean
          name: string
          sort_order: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "table_sections"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_tablet_order_v12: {
        Args: {
          p_client_uuid: string
          p_customer_id?: string
          p_items: Json
          p_notes?: string
          p_order_id?: string
          p_order_type: Database["public"]["Enums"]["order_type"]
          p_source_code?: string
          p_table_number: string
          p_tolerate_unsellable?: boolean
          p_waiter_id: string
        }
        Returns: string
      }
      create_user_v2: {
        Args: {
          p_employee_code: string
          p_full_name: string
          p_pin: string
          p_role_code: string
        }
        Returns: string
      }
      create_variant_v2: {
        Args: {
          p_cost_price?: number
          p_name?: string
          p_parent_id: string
          p_retail_price: number
          p_sku: string
          p_sort_order?: number
          p_unit?: string
          p_variant_label: string
        }
        Returns: string
      }
      current_pb1_rate: { Args: Record<PropertyKey, never>; Returns: number }
      deactivate_recipe_v1: { Args: { p_recipe_id: string }; Returns: string }
      defer_pos_order_v6: {
        Args: {
          p_customer_id: string
          p_discount_amount?: number
          p_discount_auth_id?: string
          p_discount_authorized_by?: string
          p_discount_reason?: string
          p_discount_type?: string
          p_discount_value?: number
          p_idempotency_key: string
          p_loyalty_points_redeemed?: number
          p_order_id: string
          p_payments?: Json
          p_promotions?: Json
          p_session_id: string
        }
        Returns: Json
      }
      delete_category_v2: {
        Args: { p_category_id: string; p_idempotency_key?: string }
        Returns: Json
      }
      delete_combo_v2: { Args: { p_combo_product_id: string }; Returns: Json }
      delete_customer_category_v1: {
        Args: { p_id: string }
        Returns: undefined
      }
      delete_customer_product_price_v1: {
        Args: { p_customer_id: string; p_product_id: string }
        Returns: undefined
      }
      delete_expense_threshold_v2: {
        Args: { p_threshold_id: string }
        Returns: boolean
      }
      delete_product_category_price_v1: {
        Args: { p_category_id: string; p_product_id: string }
        Returns: undefined
      }
      delete_product_v2: {
        Args: { p_idempotency_key?: string; p_product_id: string }
        Returns: Json
      }
      delete_promotion_v1: { Args: { p_promotion_id: string }; Returns: Json }
      delete_restaurant_table_v1: { Args: { p_id: string }; Returns: undefined }
      delete_role_v1: { Args: { p_code: string }; Returns: boolean }
      delete_section_v2: { Args: { p_section_id: string }; Returns: Json }
      delete_table_section_v1: { Args: { p_id: string }; Returns: undefined }
      delete_user_permission_override_v1: {
        Args: { p_permission_code: string; p_user_profile_id: string }
        Returns: boolean
      }
      delete_user_v2: {
        Args: { p_reason: string; p_user_id: string }
        Returns: Json
      }
      delete_variant_v2: { Args: { p_variant_id: string }; Returns: string }
      diag:
        | {
            Args: { msg: unknown }
            Returns: {
              error: true
            } & "Could not choose the best candidate function between: public.diag(msg => text), public.diag(msg => anyelement). Try renaming the parameters or the function itself in the database so function overloading can be resolved"
          }
        | {
            Args: { msg: string }
            Returns: {
              error: true
            } & "Could not choose the best candidate function between: public.diag(msg => text), public.diag(msg => anyelement). Try renaming the parameters or the function itself in the database so function overloading can be resolved"
          }
      diag_test_name: { Args: { "": string }; Returns: string }
      discard_held_order_v3: {
        Args: { p_order_id: string; p_reason: string }
        Returns: undefined
      }
      dispose_fixed_asset_v1: {
        Args: {
          p_asset_id: string
          p_disposal_date: string
          p_manager_pin: string
          p_notes: string
          p_proceeds_account_id: string
          p_reason: Database["public"]["Enums"]["fixed_asset_disposal_reason"]
          p_sale_price: number
        }
        Returns: Json
      }
      do_tap:
        | { Args: Record<PropertyKey, never>; Returns: string[] }
        | { Args: { "": string }; Returns: string[] }
      duplicate_recipe_v1: {
        Args: {
          p_idempotency_key?: string
          p_source_product_id: string
          p_target_product_id: string
        }
        Returns: Json
      }
      edit_b2b_order_v5: {
        Args: {
          p_expected_updated_at: string
          p_idempotency_key: string
          p_items: Json
          p_notes: string
          p_order_id: string
        }
        Returns: Json
      }
      enforce_pin_session_v2: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      enqueue_notification_v2: {
        Args: {
          p_channel?: string
          p_idempotency_key?: string
          p_recipient: string
          p_scheduled_for?: string
          p_template_code: string
          p_variables?: Json
        }
        Returns: string
      }
      evaluate_promotions_v3: {
        Args: {
          p_cart_items: Json
          p_customer_id?: string
          p_subtotal?: number
        }
        Returns: Json
      }
      expire_store_credit_v1: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      export_catalog_v1: { Args: Record<PropertyKey, never>; Returns: Json }
      export_customers_v1: {
        Args: Record<PropertyKey, never>
        Returns: {
          b2b_company_name: string
          b2b_credit_limit: number
          b2b_payment_terms_days: number
          b2b_tax_id: string
          birth_date: string
          category: string
          customer_type: string
          email: string
          marketing_consent: boolean
          name: string
          phone: string
        }[]
      }
      fail:
        | { Args: Record<PropertyKey, never>; Returns: string }
        | { Args: { "": string }; Returns: string }
      finalize_opname_v8: {
        Args: { p_count_id: string; p_idempotency_key?: string }
        Returns: Json
      }
      find_customers_by_phone_v2: {
        Args: { p_phone: string }
        Returns: {
          category: Json
          category_id: string
          created_at: string
          customer_type: Database["public"]["Enums"]["customer_type"]
          deleted_at: string
          email: string
          id: string
          last_visit_at: string
          lifetime_points: number
          loyalty_points: number
          name: string
          phone: string
          store_credit_balance: number
          total_spent: number
          total_visits: number
          updated_at: string
        }[]
      }
      findfuncs: { Args: { "": string }; Returns: string[] }
      finish: { Args: { exception_on_failure?: boolean }; Returns: string[] }
      fire_counter_order_v15: {
        Args: {
          p_client_uuid: string
          p_customer_id?: string
          p_discount_auth_id?: string
          p_discount_authorized_by?: string
          p_items: Json
          p_offline_replay?: boolean
          p_order_id?: string
          p_order_type?: Database["public"]["Enums"]["order_type"]
          p_session_id: string
          p_source_code?: string
          p_table_number?: string
          p_tolerate_unsellable?: boolean
        }
        Returns: Json
      }
      format_type_string: { Args: { "": string }; Returns: string }
      get_activity_logs_v4: {
        Args: {
          p_action?: string
          p_actor_id?: string
          p_cursor?: string
          p_date_end?: string
          p_date_start?: string
          p_entity_id?: string
          p_entity_type?: string
          p_limit?: number
        }
        Returns: {
          action: string
          actor_id: string
          actor_name: string
          actor_role: string
          created_at: string
          device_id: string
          device_label: string
          device_seq: number
          entity_id: string
          entity_type: string
          id: string
          metadata: Json
          order_id: string
          order_number: string
          payload: Json
          product_id: string
          product_name: string
          source: string
        }[]
      }
      get_ar_aging_v2: { Args: Record<PropertyKey, never>; Returns: Json }
      get_audit_logs_v4: {
        Args: {
          p_action?: string
          p_actor_id?: string
          p_cursor?: string
          p_date_end?: string
          p_date_start?: string
          p_entity_id?: string
          p_entity_type?: string
          p_limit?: number
        }
        Returns: {
          action: string
          actor_id: string
          created_at: string
          entity_id: string
          entity_type: string
          id: number
          metadata: Json
        }[]
      }
      get_b2b_dashboard_counters_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_b2b_invoice_v4: { Args: { p_order_id: string }; Returns: Json }
      get_b2b_payment_reconciliation_v1: {
        Args: { p_payment_ids: string[] }
        Returns: {
          bank_amount: number
          bank_line_ids: string[]
          bank_reference: string
          bank_transaction_date: string
          in_transit: boolean
          match_kind: string
          method: Database["public"]["Enums"]["payment_method"]
          payment_id: string
          payment_number: string
          reconciled: boolean
          reconciliation_id: string
          reconciliation_status: string
          voided: boolean
        }[]
      }
      get_b2b_settings_v1: { Args: Record<PropertyKey, never>; Returns: Json }
      get_balance_sheet_v7: { Args: { p_as_of_date: string }; Returns: Json }
      get_basket_analysis_v7: {
        Args: {
          p_date_end: string
          p_date_start: string
          p_filters?: Json
          p_top_n?: number
        }
        Returns: {
          co_occurrence_count: number
          confidence: number
          lift: number
          product_a_name: string
          product_b_name: string
          product_id_a: string
          product_id_b: string
          support_a: number
          support_b: number
          support_pair: number
        }[]
      }
      get_business_day_visibility_v2: { Args: { p_day: string }; Returns: Json }
      get_cash_flow_v6: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_cash_movement_counterparties_v2: {
        Args: Record<PropertyKey, never>
        Returns: {
          code: string
          is_cash: boolean
          name: string
        }[]
      }
      get_cash_wallet_analysis_v3: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_cash_wallet_balances_v5: {
        Args: Record<PropertyKey, never>
        Returns: {
          account_code: string
          account_name: string
          balance: number
        }[]
      }
      get_cash_wallet_ledger_v5: {
        Args: {
          p_account_code: string
          p_date_end: string
          p_date_start: string
        }
        Returns: {
          category: string
          description: string
          in_amount: number
          out_amount: number
          ref_type: string
          remark: string
          row_date: string
          saldo: number
          supplier: string
        }[]
      }
      get_cashier_variance_v3: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_combo_sales_v5: {
        Args: { p_end_date: string; p_filters?: Json; p_start_date: string }
        Returns: Json
      }
      get_current_profile_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_current_role: { Args: Record<PropertyKey, never>; Returns: string }
      get_customer_cohort_v2: {
        Args: { p_cohort_month: string; p_lookback_months?: number }
        Returns: {
          cohort_month: string
          months_since_signup: number
          retained_customers: number
          retention_pct: number
          total_revenue: number
        }[]
      }
      get_customer_product_price: {
        Args: { p_customer_id?: string; p_product_id: string }
        Returns: number
      }
      get_customer_recognized_orders_v2: {
        Args: { p_customer_id: string }
        Returns: {
          id: string
          order_type: Database["public"]["Enums"]["order_type"]
          recognized_at: string
          status: Database["public"]["Enums"]["order_status"]
          total: number
        }[]
      }
      get_customer_segments_v2: {
        Args: { p_segment_type?: string }
        Returns: {
          avg_orders: number
          customer_count: number
          segment: string
          total_spent: number
        }[]
      }
      get_customer_v3: {
        Args: { p_id: string }
        Returns: {
          category: Json
          category_id: string
          created_at: string
          customer_type: Database["public"]["Enums"]["customer_type"]
          deleted_at: string
          email: string
          id: string
          last_visit_at: string
          lifetime_points: number
          loyalty_points: number
          name: string
          phone: string
          total_spent: number
          total_visits: number
          updated_at: string
        }[]
      }
      get_daily_sales_v5: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_dashboard_action_queue_v4: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_dashboard_open_orders_v4: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_dashboard_overview_v9: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_delight_reserve_availability_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_discounts_loyalty_v3: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_display_day_closing_v2: {
        Args: { p_business_day: string }
        Returns: Json
      }
      get_display_day_closing_v3: {
        Args: { p_business_day: string }
        Returns: Json
      }
      get_display_day_review_v1: {
        Args: { p_business_day: string }
        Returns: Json
      }
      get_display_stock_activity_v4: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_expense_categories_admin_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_expense_terms_v1: {
        Args: { p_include_inactive?: boolean }
        Returns: Json
      }
      get_expenses_by_category_v2: {
        Args: {
          p_category_id?: string
          p_date_end: string
          p_date_start: string
          p_status?: string
        }
        Returns: Json
      }
      get_fixed_asset_v1: { Args: { p_asset_id: string }; Returns: Json }
      get_fixed_assets_v1: { Args: Record<PropertyKey, never>; Returns: Json }
      get_general_ledger_v5: {
        Args: {
          p_account_id: string
          p_cursor?: Json
          p_date_end: string
          p_date_start: string
          p_limit?: number
        }
        Returns: Json
      }
      get_gross_margin_by_product_v6: {
        Args: {
          p_category_id?: string
          p_end_date: string
          p_start_date: string
        }
        Returns: Json
      }
      get_invoice_print_template_v1: {
        Args: Record<PropertyKey, never>
        Returns: {
          business_name: string
          contact_text: string
          density: Database["public"]["Enums"]["invoice_print_density"]
          footer_message: string
          heading: string
          id: boolean
          margin_bottom_mm: number
          margin_left_mm: number
          margin_right_mm: number
          margin_top_mm: number
          offset_x_mm: number
          offset_y_mm: number
          paper_height_mm: number
          paper_width_mm: number
          payment_instructions: string
          revision: number
          show_contact: boolean
          show_due_date: boolean
          show_logo: boolean
          show_unit_prices: boolean
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "invoice_print_templates"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_kiosk_display_v1: { Args: Record<PropertyKey, never>; Returns: Json }
      get_kitchen_history_v1: {
        Args: {
          p_before_id?: string
          p_before_time?: string
          p_day: string
          p_section_id: string
        }
        Returns: Json
      }
      get_kitchen_products_v1: { Args: { p_section_id: string }; Returns: Json }
      get_kitchen_stations_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_kitchen_submission_v1: {
        Args: { p_idempotency_key: string }
        Returns: Json
      }
      get_lan_registry_v1: { Args: Record<PropertyKey, never>; Returns: Json }
      get_low_stock_v5: {
        Args: Record<PropertyKey, never>
        Returns: {
          current_qty: number
          min_stock_threshold: number
          product_id: string
          product_name: string
          product_sku: string
          shortfall: number
          unit: string
        }[]
      }
      get_loyalty_multiplier: {
        Args: { p_lifetime_points: number }
        Returns: number
      }
      get_loyalty_tier: { Args: { p_lifetime_points: number }; Returns: string }
      get_movement_aggregates_v6: {
        Args: {
          p_date_end?: string
          p_date_start?: string
          p_movement_type?: string
          p_product_id?: string
          p_section_id?: string
        }
        Returns: Json
      }
      get_off_hours_sales_v2: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_operational_products_v2: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_operational_products_v3: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_operational_products_v4: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_opname_items_v1: { Args: { p_count_id: string }; Returns: Json }
      get_orders_counters_v6: {
        Args: { p_end: string; p_filters?: Json; p_start: string }
        Returns: Json
      }
      get_orders_list_v8: {
        Args: {
          p_cursor_id?: string
          p_cursor_val?: string
          p_dir?: string
          p_end: string
          p_filters?: Json
          p_limit?: number
          p_sort?: string
          p_start: string
        }
        Returns: Json
      }
      get_payments_by_method_v5: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_payroll_deduction_context_v1: {
        Args: { p_customer_id: string }
        Returns: Json
      }
      get_pb1_report_v8: {
        Args: { p_period_month: number; p_period_year: number }
        Returns: Json
      }
      get_permission_changes_v3: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_po_invoice_verification_v1: {
        Args: { p_po_id: string }
        Returns: Json
      }
      get_pos_activity_v3: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_pos_b2b_debts_v4: {
        Args: { p_customer_id?: string; p_lookback_days?: number }
        Returns: {
          b2b_credit_limit: number
          b2b_current_balance: number
          created_at: string
          customer_id: string
          customer_name: string
          customer_phone: string
          order_id: string
          order_number: string
          order_type: string
          outstanding: number
          paid: number
          total: number
        }[]
      }
      get_pos_events_v3: {
        Args: {
          p_actor_id?: string
          p_cursor?: string
          p_device_id?: string
          p_end_date: string
          p_event_types?: string[]
          p_limit?: number
          p_order_id?: string
          p_start_date: string
        }
        Returns: Json
      }
      get_pos_margin_v4: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_pos_order_snapshot_v5: { Args: { p_order_id: string }; Returns: Json }
      get_pos_order_type_category_mix_v4: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_pos_payment_breakdown_v3: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_pos_product_price_v1: {
        Args: { p_customer_id?: string; p_product_id: string }
        Returns: number
      }
      get_pos_sales_overview_v3: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_pos_sessions_report_v5: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_pos_top_products_v4: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_pos_transaction_history_v2: {
        Args: { p_order_number?: string; p_session_id: string }
        Returns: Json
      }
      get_pos_voids_refunds_v3: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_price_changes_v1: {
        Args: {
          p_date_end: string
          p_date_start: string
          p_product_id?: string
        }
        Returns: Json
      }
      get_product_analytics_v5: {
        Args: { p_days?: number; p_product_id: string }
        Returns: Json
      }
      get_product_dashboard_v9: {
        Args: { p_days?: number; p_product_id: string }
        Returns: Json
      }
      get_product_performance_v4: {
        Args: { p_days?: number; p_product_id: string }
        Returns: Json
      }
      get_product_sales_lines_v7: {
        Args: {
          p_cursor?: string
          p_end_date: string
          p_filters?: Json
          p_limit?: number
          p_product_id: string
          p_start_date: string
        }
        Returns: Json
      }
      get_production_efficiency_v1: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_production_report_v1: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_production_suggestions_v5: {
        Args: {
          p_lookback_days?: number
          p_priority_high?: number
          p_priority_medium?: number
        }
        Returns: {
          avg_daily_sales: number
          current_stock: number
          days_of_stock: number
          priority: string
          product_id: string
          product_name: string
          product_sku: string
          production_rounding_step: number
          suggested_quantity: number
        }[]
      }
      get_production_vs_sales_v5: {
        Args: {
          p_category_id?: string
          p_end_date: string
          p_product_id?: string
          p_start_date: string
        }
        Returns: Json
      }
      get_profit_loss_v6: {
        Args: {
          p_date_end: string
          p_date_start: string
          p_section_id?: string
        }
        Returns: Json
      }
      get_promo_roi_v2: {
        Args: {
          p_date_end: string
          p_date_start: string
          p_promotion_id: string
        }
        Returns: Json
      }
      get_purchase_by_date_v1: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_purchase_by_supplier_v2: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_purchase_cogs_breakdown_v1: {
        Args: {
          p_category_id?: string
          p_date_end: string
          p_date_start: string
        }
        Returns: Json
      }
      get_purchase_item_lines_v1: {
        Args: {
          p_date_end: string
          p_date_start: string
          p_limit?: number
          p_offset?: number
          p_product_id: string
          p_status?: string
          p_supplier_id?: string
        }
        Returns: Json
      }
      get_purchase_items_v2: {
        Args: {
          p_category_id?: string
          p_date_end: string
          p_date_start: string
          p_product_id?: string
          p_status?: string
          p_supplier_id?: string
        }
        Returns: Json
      }
      get_purchase_price_points_v1: {
        Args: {
          p_end_date: string
          p_product_id: string
          p_start_date: string
          p_supplier_id?: string
        }
        Returns: Json
      }
      get_purchase_price_trends_v1: {
        Args: {
          p_end_date: string
          p_start_date: string
          p_supplier_id?: string
        }
        Returns: Json
      }
      get_refunds_report_v3: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_reorder_suggestions_v4: {
        Args: { p_buffer_days?: number; p_lookback_days?: number }
        Returns: {
          avg_daily_usage: number
          current_stock: number
          days_of_stock: number
          last_purchase_at: string
          min_stock_threshold: number
          product_id: string
          product_name: string
          product_sku: string
          suggested_order_qty: number
          supplier_id: string
          supplier_name: string
          unit: string
        }[]
      }
      get_sales_by_category_v7: {
        Args: { p_date_end: string; p_date_start: string; p_filters?: Json }
        Returns: {
          category_id: string
          category_name: string
          qty: number
          total: number
        }[]
      }
      get_sales_by_customer_v4: {
        Args: {
          p_churn_min_orders?: number
          p_customer_type?: string
          p_end_date: string
          p_filters?: Json
          p_start_date: string
        }
        Returns: Json
      }
      get_sales_by_hour_range_v1: {
        Args: { p_date_end: string; p_date_start: string; p_filters?: Json }
        Returns: {
          dow: number
          hour: number
          order_count: number
          total: number
        }[]
      }
      get_sales_by_hour_v5: {
        Args: { p_date: string }
        Returns: {
          hour: number
          order_count: number
          total: number
        }[]
      }
      get_sales_by_origin_v4: {
        Args: { p_end_date: string; p_filters?: Json; p_start_date: string }
        Returns: Json
      }
      get_sales_by_product_v6: {
        Args: {
          p_category_id?: string
          p_end_date: string
          p_filters?: Json
          p_start_date: string
        }
        Returns: Json
      }
      get_sales_by_staff_v6: {
        Args: { p_date_end: string; p_date_start: string; p_filters?: Json }
        Returns: {
          avg_basket: number
          order_count: number
          staff_id: string
          staff_name: string
          total: number
        }[]
      }
      get_sales_by_table_v4: {
        Args: { p_end_date: string; p_filters?: Json; p_start_date: string }
        Returns: Json
      }
      get_settings_by_category_v10: {
        Args: { p_category: string }
        Returns: Json
      }
      get_settings_hub_summary_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_shift_close_preview_v2: {
        Args: { p_session_id: string }
        Returns: Json
      }
      get_shift_close_print_v1: {
        Args: { p_session_id: string }
        Returns: Json
      }
      get_staff_assistant_conversation_v1: {
        Args: { p_conversation_id: string }
        Returns: Json
      }
      get_staff_performance_v4: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_stock_config_issues_v5: {
        Args: Record<PropertyKey, never>
        Returns: {
          category_name: string
          current_stock: number
          deduct_stock: boolean
          issue_type: string
          name: string
          product_id: string
          recipe_lines: number
          severity: string
          sku: string
          track_inventory: boolean
        }[]
      }
      get_stock_counters_v4: {
        Args: { p_category_id?: string; p_search?: string }
        Returns: {
          low_count: number
          negative_count: number
          total_count: number
          untracked_count: number
          zero_count: number
        }[]
      }
      get_stock_declarations_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_stock_levels_v7: {
        Args: {
          p_bucket?: Database["public"]["Enums"]["stock_bucket"]
          p_category_id?: string
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_sort?: string
          p_sort_dir?: string
        }
        Returns: {
          category_id: string
          category_name: string
          current_stock: number
          last_movement_at: string
          min_stock_threshold: number
          name: string
          product_id: string
          sku: string
          stock_value: number
          track_inventory: boolean
          unit: string
        }[]
      }
      get_stock_movement_ledger_v5: {
        Args: {
          p_end: string
          p_limit?: number
          p_movement_type?: string
          p_product_id?: string
          p_section_id?: string
          p_start: string
        }
        Returns: Json
      }
      get_stock_movement_ledger_v6: {
        Args: {
          p_end: string
          p_limit?: number
          p_movement_type?: string
          p_product_id?: string
          p_section_id?: string
          p_start: string
        }
        Returns: Json
      }
      get_stock_movements_v7: {
        Args: {
          p_cursor?: string
          p_end: string
          p_limit?: number
          p_movement_type?: string
          p_product_id?: string
          p_start: string
        }
        Returns: Json
      }
      get_stock_position_v4: { Args: { p_as_of?: string }; Returns: Json }
      get_stock_variance_v6: {
        Args: { p_date_end?: string; p_date_start?: string }
        Returns: {
          closing: number
          consumed: number
          corrected: number
          current_qty: number
          opening: number
          other: number
          product_id: string
          product_name: string
          sku: string
          sold: number
          stock_in: number
          wasted: number
        }[]
      }
      get_stock_variance_v7: {
        Args: { p_date_end?: string; p_date_start?: string }
        Returns: {
          closing: number
          consumed: number
          corrected: number
          current_qty: number
          opening: number
          other: number
          product_id: string
          product_name: string
          sku: string
          sold: number
          stock_in: number
          unit: string
          unit_cost: number
          wasted: number
        }[]
      }
      get_supplier_payments_v2: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: Json
      }
      get_trial_balance_v6: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_user_kitchen_access_v1: {
        Args: { p_user_profile_id: string }
        Returns: Json
      }
      get_wastage_report_v4: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_wastage_report_v6: {
        Args: { p_date_end: string; p_date_start: string }
        Returns: Json
      }
      get_zreport_snapshot_v3: { Args: { p_zreport_id: string }; Returns: Json }
      grant_store_credit_v1: {
        Args: {
          p_amount: number
          p_authorization_id: string
          p_customer_id: string
          p_idempotency_key?: string
          p_reason: string
        }
        Returns: Json
      }
      has_kiosk_jwt: { Args: { p_required_scope?: string }; Returns: boolean }
      has_permission: {
        Args: { p_perm: string; p_uid: string }
        Returns: boolean
      }
      has_permission_for_profile: {
        Args: { p_perm: string; p_profile_id: string }
        Returns: boolean
      }
      has_unique: { Args: { "": string }; Returns: string }
      hash_pin: { Args: { p_pin: string }; Returns: string }
      hold_fired_order_v6: {
        Args: { p_order_id: string; p_session_id?: string }
        Returns: undefined
      }
      import_catalog_v2: {
        Args: {
          p_dry_run?: boolean
          p_idempotency_key?: string
          p_payload: Json
        }
        Returns: Json
      }
      import_customers_v2: {
        Args: {
          p_dry_run?: boolean
          p_idempotency_key?: string
          p_payload: Json
        }
        Returns: Json
      }
      import_expenses_v3: {
        Args: {
          p_dry_run?: boolean
          p_idempotency_key?: string
          p_payload: Json
        }
        Returns: Json
      }
      import_purchases_v3: {
        Args: {
          p_dry_run?: boolean
          p_idempotency_key?: string
          p_payload: Json
        }
        Returns: Json
      }
      import_sales_v2: {
        Args: {
          p_dry_run?: boolean
          p_idempotency_key?: string
          p_payload: Json
        }
        Returns: Json
      }
      import_suppliers_v2: {
        Args: {
          p_dry_run?: boolean
          p_idempotency_key?: string
          p_payload: Json
        }
        Returns: Json
      }
      import_wifi_vouchers_v1: {
        Args: {
          p_batch_label: string
          p_codes: string[]
          p_ssid: string
          p_valid_until: string
        }
        Returns: number
      }
      in_todo: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_authenticated: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_business_owner_v1: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      is_empty: { Args: { "": string }; Returns: string }
      is_pin_session_active_v1: {
        Args: { p_auth_user_id: string; p_session_id: string }
        Returns: boolean
      }
      isnt_empty: { Args: { "": string }; Returns: string }
      kds_bump_item_v2: {
        Args: { p_idempotency_key?: string; p_order_item_id: string }
        Returns: {
          bumped_at: string | null
          cancel_idempotency_key: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_reason: string | null
          client_line_id: string | null
          combo_components: Json | null
          created_at: string
          discount_amount: number
          discount_reason: string | null
          discount_type: string | null
          discount_value: number | null
          dispatch_station: string | null
          dispatch_stations: string[] | null
          id: string
          is_cancelled: boolean
          is_locked: boolean
          is_promo_gift: boolean
          kitchen_status: string
          line_total: number
          modifier_ingredients_deducted: Json | null
          modifiers: NonNullable<Json>
          modifiers_total: number
          name_snapshot: string
          order_id: string
          prep_started_at: string | null
          product_id: string
          promotion_id: string | null
          quantity: number
          ready_at: string | null
          sent_to_kitchen_at: string | null
          served_at: string | null
          served_by: string | null
          unit_price: number
        }
        SetofOptions: {
          from: "*"
          to: "order_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      kds_bump_order_v2: {
        Args: { p_idempotency_key?: string; p_order_id: string }
        Returns: number
      }
      kds_recall_order_v2: {
        Args: { p_order_id: string; p_reason?: string }
        Returns: number
      }
      kds_start_prep_timer_v1: {
        Args: { p_order_item_id: string }
        Returns: {
          bumped_at: string | null
          cancel_idempotency_key: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_reason: string | null
          client_line_id: string | null
          combo_components: Json | null
          created_at: string
          discount_amount: number
          discount_reason: string | null
          discount_type: string | null
          discount_value: number | null
          dispatch_station: string | null
          dispatch_stations: string[] | null
          id: string
          is_cancelled: boolean
          is_locked: boolean
          is_promo_gift: boolean
          kitchen_status: string
          line_total: number
          modifier_ingredients_deducted: Json | null
          modifiers: NonNullable<Json>
          modifiers_total: number
          name_snapshot: string
          order_id: string
          prep_started_at: string | null
          product_id: string
          promotion_id: string | null
          quantity: number
          ready_at: string | null
          sent_to_kitchen_at: string | null
          served_at: string | null
          served_by: string | null
          unit_price: number
        }
        SetofOptions: {
          from: "*"
          to: "order_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      kds_undo_bump_v2: {
        Args: { p_order_item_id: string }
        Returns: {
          bumped_at: string | null
          cancel_idempotency_key: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_reason: string | null
          client_line_id: string | null
          combo_components: Json | null
          created_at: string
          discount_amount: number
          discount_reason: string | null
          discount_type: string | null
          discount_value: number | null
          dispatch_station: string | null
          dispatch_stations: string[] | null
          id: string
          is_cancelled: boolean
          is_locked: boolean
          is_promo_gift: boolean
          kitchen_status: string
          line_total: number
          modifier_ingredients_deducted: Json | null
          modifiers: NonNullable<Json>
          modifiers_total: number
          name_snapshot: string
          order_id: string
          prep_started_at: string | null
          product_id: string
          promotion_id: string | null
          quantity: number
          ready_at: string | null
          sent_to_kitchen_at: string | null
          served_at: string | null
          served_by: string | null
          unit_price: number
        }
        SetofOptions: {
          from: "*"
          to: "order_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      list_login_users_v1: {
        Args: Record<PropertyKey, never>
        Returns: {
          display_name: string
          id: string
          role: string
        }[]
      }
      list_pos_outstanding_v1: {
        Args: { p_limit?: number; p_offset?: number; p_search?: string }
        Returns: {
          created_at: string
          customer_id: string
          customer_name: string
          due: number
          order_id: string
          order_number: string
          paid: number
          total: number
          total_count: number
        }[]
      }
      list_recipes_v1: { Args: { p_product_id: string }; Returns: Json[] }
      list_second_approvers_v1: {
        Args: { p_permission: string }
        Returns: {
          employee_code: string
          full_name: string
          id: string
          role_code: string
        }[]
      }
      list_staff_assistant_conversations_v1: {
        Args: { p_before?: string; p_limit?: number }
        Returns: Json
      }
      lives_ok: { Args: { "": string }; Returns: string }
      logout_user_session_v1: {
        Args: { p_session_id: string; p_user_id: string }
        Returns: boolean
      }
      manage_display_device_v1: {
        Args: {
          p_action: string
          p_actor_id: string
          p_device_id?: string
          p_label?: string
        }
        Returns: Json
      }
      manage_lan_device_v1: {
        Args: {
          p_action: string
          p_actor_id: string
          p_device_id?: string
          p_permissions?: string[]
        }
        Returns: Json
      }
      mark_item_served: {
        Args: { p_item_id: string }
        Returns: {
          bumped_at: string | null
          cancel_idempotency_key: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_reason: string | null
          client_line_id: string | null
          combo_components: Json | null
          created_at: string
          discount_amount: number
          discount_reason: string | null
          discount_type: string | null
          discount_value: number | null
          dispatch_station: string | null
          dispatch_stations: string[] | null
          id: string
          is_cancelled: boolean
          is_locked: boolean
          is_promo_gift: boolean
          kitchen_status: string
          line_total: number
          modifier_ingredients_deducted: Json | null
          modifiers: NonNullable<Json>
          modifiers_total: number
          name_snapshot: string
          order_id: string
          prep_started_at: string | null
          product_id: string
          promotion_id: string | null
          quantity: number
          ready_at: string | null
          sent_to_kitchen_at: string | null
          served_at: string | null
          served_by: string | null
          unit_price: number
        }
        SetofOptions: {
          from: "*"
          to: "order_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      next_count_number: { Args: Record<PropertyKey, never>; Returns: string }
      next_expense_number: { Args: { p_date?: string }; Returns: string }
      next_journal_entry_number: { Args: { p_date: string }; Returns: string }
      no_plan: { Args: Record<PropertyKey, never>; Returns: boolean[] }
      notify_birthday_customers_v2: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      num_failed: { Args: Record<PropertyKey, never>; Returns: number }
      open_shift_v1: {
        Args: {
          p_opening_cash: number
          p_opening_denominations?: Json
          p_opening_notes?: string
          p_terminal_id: string
        }
        Returns: Json
      }
      os_name: { Args: Record<PropertyKey, never>; Returns: string }
      override_po_invoice_check_v1: {
        Args: {
          p_idempotency_key: string
          p_manager_pin: string
          p_po_id: string
          p_reason: string
        }
        Returns: Json
      }
      pass:
        | { Args: Record<PropertyKey, never>; Returns: string }
        | { Args: { "": string }; Returns: string }
      pay_existing_order_v27: {
        Args: {
          p_customer_id?: string
          p_discount_amount?: number
          p_discount_auth_id?: string
          p_discount_authorized_by?: string
          p_discount_reason?: string
          p_discount_type?: string
          p_discount_value?: number
          p_idempotency_key?: string
          p_loyalty_points_redeemed?: number
          p_offline_replay?: boolean
          p_order_id: string
          p_outstanding?: boolean
          p_payment?: Json
          p_payments?: Json
          p_promotions?: Json
          p_session_id?: string
        }
        Returns: Json
      }
      pay_expense_v6: {
        Args: { p_expense_id: string; p_payment_method?: string }
        Returns: Json
      }
      pg_version: { Args: Record<PropertyKey, never>; Returns: string }
      pg_version_num: { Args: Record<PropertyKey, never>; Returns: number }
      pgtap_version: { Args: Record<PropertyKey, never>; Returns: number }
      pick_notifications_batch_v2: {
        Args: { p_limit?: number }
        Returns: {
          body: string
          channel: string
          id: string
          recipient: string
          retries: number
          scheduled_for: string
          status: string
          subject: string
          template_code: string
          variables: Json
        }[]
      }
      pickup_tablet_order_v3: {
        Args: { p_order_id: string; p_session_id: string }
        Returns: {
          b2b_delivered_at: string | null
          b2b_stock_consumed_at: string | null
          created_at: string
          created_via: string
          customer_id: string | null
          discount_amount: number
          discount_authorized_by: string | null
          discount_reason: string | null
          discount_type: string | null
          discount_value: number | null
          financial_import_document_id: string | null
          id: string
          idempotency_key: string | null
          import_reference: string | null
          invoice_number: string | null
          is_held: boolean
          is_historical_import: boolean
          loyalty_points_earned: number
          loyalty_points_redeemed: number
          loyalty_redemption_amount: number
          notes: string | null
          order_number: string
          order_type: Database["public"]["Enums"]["order_type"]
          outstanding_at: string | null
          paid_at: string | null
          pickup_date: string | null
          promotion_total: number
          recipe_consumption_revision: number | null
          sent_to_kitchen_at: string | null
          served_by: string | null
          session_id: string | null
          status: Database["public"]["Enums"]["order_status"]
          subtotal: number
          table_number: string | null
          tax_amount: number
          total: number
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
          waiter_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "orders"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      po_paid_amount: {
        Args: {
          po: Omit<
            Database["public"]["Tables"]["purchase_orders"]["Row"],
            Database["public"]["Tables"]["purchase_orders"]["ComputedFields"]
          >
        }
        Returns: number
      }
      po_payment_status: {
        Args: {
          po: Omit<
            Database["public"]["Tables"]["purchase_orders"]["Row"],
            Database["public"]["Tables"]["purchase_orders"]["ComputedFields"]
          >
        }
        Returns: string
      }
      post_bank_books_import_v1: {
        Args: { p_actor?: string; p_dry_run?: boolean; p_entries: Json }
        Returns: Json
      }
      post_stock_chain_catchup_v2: {
        Args: { p_actor?: string; p_dry_run?: boolean }
        Returns: Json
      }
      preview_cash_journal_import_v3: {
        Args: { p_payload: Json }
        Returns: Json
      }
      preview_historical_import_v4: { Args: { p_payload: Json }; Returns: Json }
      receive_purchase_order_v9: {
        Args: {
          p_idempotency_key?: string
          p_po_id: string
          p_received_items: Json
        }
        Returns: Json
      }
      recipe_bom_full_v6: {
        Args: { p_max_depth?: number; p_product_id: string }
        Returns: {
          cost_price: number
          current_stock: number
          line_cost: number
          material_id: string
          material_name: string
          material_unit: string
          qty_in_base: number
          qty_per_unit: number
          recipe_unit: string
        }[]
      }
      recipe_cost_history_v1: {
        Args: { p_from: string; p_product_id?: string; p_to: string }
        Returns: {
          baseline_cost: number
          change_count: number
          change_note: string
          cost_per_unit: number
          created_at: string
          delta_pct: number
          product_id: string
          product_name: string
          version_number: number
        }[]
      }
      recipe_direct_cost_v4: {
        Args: { p_product_id: string }
        Returns: {
          cost_price: number
          current_stock: number
          line_cost: number
          material_id: string
          material_name: string
          material_unit: string
          qty_in_base: number
          qty_per_unit: number
          recipe_unit: string
        }[]
      }
      reclass_boss_withdrawals_to_safe_v1: {
        Args: { p_actor?: string; p_dry_run?: boolean; p_entry_ids: string[] }
        Returns: Json
      }
      recompute_all_recipe_costs_v3: {
        Args: { p_max_plausible?: number }
        Returns: Json
      }
      recompute_recipe_cost_v3: {
        Args: { p_max_plausible?: number; p_product_id: string }
        Returns: Json
      }
      recompute_recipe_margins_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      reconcile_b2b_balance_v1: {
        Args: { p_customer_id?: string }
        Returns: {
          cached_balance: number
          customer_id: string
          customer_name: string
          derived_balance: number
          drift: number
          has_drift: boolean
        }[]
      }
      record_b2b_payment_v8: {
        Args: {
          p_amount: number
          p_confirm_backdate?: boolean
          p_customer_id: string
          p_idempotency_key?: string
          p_invoice_ids?: string[]
          p_method: Database["public"]["Enums"]["payment_method"]
          p_notes?: string
          p_paid_at?: string
          p_proof_path?: string
          p_reference?: string
        }
        Returns: Json
      }
      record_batch_production_v14: {
        Args: { p_batch: Json; p_items: Json }
        Returns: Json
      }
      record_cash_movement_v4: {
        Args: {
          p_amount: number
          p_counterparty_account_code?: string
          p_direction: string
          p_idempotency_key?: string
          p_reason: string
          p_reason_code?: string
          p_session_id: string
        }
        Returns: Json
      }
      record_cash_wallet_movement_v4: {
        Args: {
          p_amount: number
          p_approver_id?: string
          p_approver_pin?: string
          p_idempotency_key: string
          p_movement_date: string
          p_movement_type: string
          p_remark: string
          p_wallet_code?: string
        }
        Returns: Json
      }
      record_incoming_stock_v6: {
        Args: {
          p_idempotency_key?: string
          p_product_id: string
          p_quantity: number
          p_reason?: string
          p_supplier_id?: string
          p_unit_cost?: number
        }
        Returns: Json
      }
      record_kitchen_production_v7: { Args: { p_request: Json }; Returns: Json }
      record_pin_failure_v2: {
        Args: { p_source?: string; p_user_id: string }
        Returns: Json
      }
      record_po_invoice_check_v1: {
        Args: {
          p_corrections: Json
          p_extraction: Json
          p_findings: Json
          p_fingerprint: string
          p_idempotency_key: string
          p_invoice_path: string
          p_message: string
          p_model: string
          p_po_id: string
          p_reasons: string[]
          p_session_id: string
          p_status: string
        }
        Returns: Json
      }
      record_po_payment_v4: {
        Args: {
          p_amount: number
          p_idempotency_key?: string
          p_method: string
          p_paid_at?: string
          p_po_id: string
          p_reference?: string
        }
        Returns: Json
      }
      record_pos_events_v1: {
        Args: { p_device_token: string; p_events: Json }
        Returns: Json
      }
      record_production_v12: {
        Args: {
          p_actual_yield_qty?: number
          p_batch_number?: string
          p_expected_yield_qty?: number
          p_force_negative?: boolean
          p_idempotency_key?: string
          p_notes?: string
          p_product_id: string
          p_quantity_produced: number
          p_quantity_waste?: number
          p_recurse_subrecipes?: boolean
          p_section_id: string
          p_waste_reason?: Database["public"]["Enums"]["waste_reason"]
          p_yield_variance_reason?: string
        }
        Returns: Json
      }
      record_rate_limit_v1: {
        Args: {
          p_bucket_key: string
          p_function_name: string
          p_ip_address: string
          p_max_per_window: number
          p_window_sec?: number
        }
        Returns: {
          allowed: boolean
          current_count: number
          retry_after_sec: number
        }[]
      }
      record_staff_assistant_answer_v1: {
        Args: {
          p_content: string
          p_message_id: string
          p_model: string
          p_outcome: string
          p_session_id: string
          p_usage: Json
        }
        Returns: Json
      }
      record_stock_movement_v2: {
        Args: {
          p_allow_negative?: boolean
          p_from_section_id?: string
          p_idempotency_key?: string
          p_lot_id?: string
          p_metadata?: Json
          p_movement_type: Database["public"]["Enums"]["movement_type"]
          p_product_id: string
          p_quantity: number
          p_reason: string
          p_supplier_id?: string
          p_to_section_id?: string
          p_unit?: string
          p_unit_cost?: number
        }
        Returns: Json
      }
      record_supplier_payment_v3: {
        Args: {
          p_amount: number
          p_idempotency_key?: string
          p_method: string
          p_paid_at?: string
          p_po_ids: string[]
          p_reference?: string
          p_supplier_id: string
        }
        Returns: Json
      }
      refresh_mv_stock_variance: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      refund_order_rpc_v14: {
        Args: {
          p_acting_auth_user_id: string
          p_authorized_by: string
          p_idempotency_key: string
          p_lines: Json
          p_order_id: string
          p_reason: string
          p_tenders: Json
        }
        Returns: Json
      }
      refund_order_rpc_v16: {
        Args: {
          p_acting_auth_user_id: string
          p_authorized_by: string
          p_idempotency_key: string
          p_lines: Json
          p_order_id: string
          p_reason: string
          p_refund_source?: string
          p_session_id?: string
          p_tenders: Json
        }
        Returns: Json
      }
      register_existing_fixed_asset_v1: {
        Args: {
          p_accumulated: number
          p_accumulated_as_of: string
          p_asset_type: Database["public"]["Enums"]["fixed_asset_type"]
          p_cost: number
          p_idempotency_key: string
          p_in_service_date: string
          p_name: string
          p_tax_group: Database["public"]["Enums"]["fixed_asset_tax_group"]
        }
        Returns: Json
      }
      register_pos_device_v1: {
        Args: { p_device_token: string; p_kind: string; p_label: string }
        Returns: string
      }
      reject_expense_v2: {
        Args: { p_expense_id: string; p_reason: string }
        Returns: undefined
      }
      reject_stock_declaration_v2: {
        Args: { p_declaration_id: string; p_reason: string }
        Returns: Json
      }
      release_business_day_v1: {
        Args: { p_count_id: string; p_day: string }
        Returns: Json
      }
      remove_order_item_v4: {
        Args: { p_idempotency_key: string; p_order_item_id: string }
        Returns: Json
      }
      reopen_fiscal_period_v2: {
        Args: { p_manager_pin: string; p_period_id: string; p_reason: string }
        Returns: Json
      }
      reopen_held_order_v11: {
        Args: { p_order_id: string; p_session_id?: string }
        Returns: Json
      }
      reorder_categories_v2: {
        Args: { p_ordered_ids: string[] }
        Returns: Json
      }
      reorder_recipe_rows_v1: {
        Args: { p_product_id: string; p_recipe_ids: string[] }
        Returns: number
      }
      reorder_variants_v2: {
        Args: { p_ordered_variant_ids: string[]; p_parent_id: string }
        Returns: number
      }
      replay_kds_offline_status_v1: {
        Args: {
          p_actor_id: string
          p_client_line_id: string
          p_client_uuid: string
          p_idempotency_key: string
          p_observed_at: string
          p_status: string
        }
        Returns: Json
      }
      request_has_active_pin_session_v1: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      reset_user_pin_v2: {
        Args: { p_new_pin: string; p_user_id: string }
        Returns: undefined
      }
      resolve_kds_offline_order_v1: {
        Args: { p_client_uuid: string }
        Returns: Json
      }
      resolve_mapping_account: {
        Args: { p_mapping_key: string }
        Returns: string
      }
      retry_sale_journal_entry_v5: {
        Args: { p_order_id: string }
        Returns: Json
      }
      return_display_to_kitchen_v4: {
        Args: {
          p_idempotency_key?: string
          p_product_id: string
          p_quantity: number
          p_reason?: string
        }
        Returns: Json
      }
      return_display_to_kitchen_v5: {
        Args: {
          p_idempotency_key?: string
          p_product_id: string
          p_quantity: number
          p_reason?: string
        }
        Returns: Json
      }
      reverse_manual_je_v1: {
        Args: {
          p_idempotency_key: string
          p_je_id: string
          p_manager_pin: string
          p_reason: string
        }
        Returns: Json
      }
      reverse_po_payment_v1: {
        Args: {
          p_idempotency_key: string
          p_manager_pin: string
          p_payment_id: string
          p_reason: string
        }
        Returns: Json
      }
      revert_production_v5: {
        Args: { p_production_id: string; p_reason: string }
        Returns: Json
      }
      revert_production_v6: {
        Args: { p_production_id: string; p_reason: string }
        Returns: Json
      }
      round_idr: { Args: { amount: number }; Returns: number }
      run_fixed_asset_depreciation_v1: {
        Args: { p_as_of?: string }
        Returns: Json
      }
      runtests:
        | { Args: Record<PropertyKey, never>; Returns: string[] }
        | { Args: { "": string }; Returns: string[] }
      sales_day_visible_before_v1: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      save_expense_term_v1: {
        Args: {
          p_aliases?: string[]
          p_category_id: string
          p_code: string
          p_is_active?: boolean
          p_name: string
          p_term_id?: string
        }
        Returns: string
      }
      search_customers_v4: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          category: Json
          category_id: string
          created_at: string
          customer_type: Database["public"]["Enums"]["customer_type"]
          deleted_at: string
          email: string
          id: string
          last_visit_at: string
          lifetime_points: number
          loyalty_points: number
          name: string
          phone: string
          store_credit_balance: number
          total_spent: number
          total_visits: number
          updated_at: string
        }[]
      }
      search_ingredients_v4: {
        Args: { p_kind?: string; p_limit?: number; p_query?: string }
        Returns: {
          cost_price: number
          current_stock: number
          has_recipe: boolean
          kind: string
          name: string
          product_id: string
          sku: string
          unit: string
        }[]
      }
      search_orders_v3: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          created_at: string
          customer_name: string
          id: string
          order_number: string
          order_type: Database["public"]["Enums"]["order_type"]
          status: Database["public"]["Enums"]["order_status"]
          total: number
        }[]
      }
      send_items_to_kitchen: {
        Args: { p_item_ids: string[] }
        Returns: {
          bumped_at: string | null
          cancel_idempotency_key: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_reason: string | null
          client_line_id: string | null
          combo_components: Json | null
          created_at: string
          discount_amount: number
          discount_reason: string | null
          discount_type: string | null
          discount_value: number | null
          dispatch_station: string | null
          dispatch_stations: string[] | null
          id: string
          is_cancelled: boolean
          is_locked: boolean
          is_promo_gift: boolean
          kitchen_status: string
          line_total: number
          modifier_ingredients_deducted: Json | null
          modifiers: NonNullable<Json>
          modifiers_total: number
          name_snapshot: string
          order_id: string
          prep_started_at: string | null
          product_id: string
          promotion_id: string | null
          quantity: number
          ready_at: string | null
          sent_to_kitchen_at: string | null
          served_at: string | null
          served_by: string | null
          unit_price: number
        }[]
        SetofOptions: {
          from: "*"
          to: "order_items"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      set_delight_combo_v1: {
        Args: { p_combo_id: string; p_is_delight: boolean }
        Returns: Json
      }
      set_expense_equipment_v1: {
        Args: {
          p_asset_name?: string
          p_asset_type: Database["public"]["Enums"]["fixed_asset_type"]
          p_expense_id: string
          p_quantity?: number
          p_tax_group?: Database["public"]["Enums"]["fixed_asset_tax_group"]
        }
        Returns: Json
      }
      set_expense_receipt_v3: {
        Args: {
          p_expected_path?: string
          p_expense_id: string
          p_idempotency_key?: string
          p_storage_path?: string
        }
        Returns: Json
      }
      set_expense_threshold_v4: {
        Args: {
          p_amount_max?: number
          p_amount_min?: number
          p_category_id?: string
          p_steps?: Json
          p_threshold_id?: string
        }
        Returns: string
      }
      set_kot_copies_waiter_v1: {
        Args: { p_copies: number }
        Returns: undefined
      }
      set_loyalty_settings_v1: {
        Args: {
          p_points_per_voucher: number
          p_tranche_amount: number
          p_voucher_value: number
        }
        Returns: Json
      }
      set_opname_count_v3: {
        Args: {
          p_count_item_id: string
          p_counted_qty: number
          p_notes?: string
        }
        Returns: Json
      }
      set_po_invoice_v3: {
        Args: {
          p_expected_path?: string
          p_idempotency_key?: string
          p_po_id: string
          p_storage_path?: string
        }
        Returns: Json
      }
      set_product_base_unit_v4: {
        Args: { p_new_unit: string; p_product_id: string }
        Returns: Json
      }
      set_product_display_settings_v1: {
        Args: {
          p_count_mode: Database["public"]["Enums"]["display_count_mode"]
          p_day_end_rule: Database["public"]["Enums"]["display_day_end_rule"]
          p_feed: Database["public"]["Enums"]["display_feed"]
          p_max_age_hours: number
          p_product_id: string
        }
        Returns: Json
      }
      set_product_is_test_v2: {
        Args: { p_is_test: boolean; p_product_id: string }
        Returns: Json
      }
      set_product_sections_v2: {
        Args: {
          p_primary_section_id: string
          p_product_id: string
          p_section_ids: string[]
        }
        Returns: Json
      }
      set_product_units_v2: {
        Args: { p_alts: Json; p_contexts: Json; p_product_id: string }
        Returns: Json
      }
      set_production_rounding_step_v1: {
        Args: { p_product_id: string; p_step: number }
        Returns: Json
      }
      set_role_permission_v1: {
        Args: {
          p_granted: boolean
          p_permission_code: string
          p_role_code: string
        }
        Returns: boolean
      }
      set_setting_v13: {
        Args: { p_category: string; p_key: string; p_value: Json }
        Returns: undefined
      }
      set_table_position_v1: {
        Args: { p_grid_x: number; p_grid_y: number; p_id: string }
        Returns: {
          created_at: string
          deleted_at: string | null
          grid_x: number | null
          grid_y: number | null
          id: string
          is_active: boolean
          name: string
          seats: number
          section_id: string | null
          sort_order: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "restaurant_tables"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_user_active_v1: {
        Args: { p_is_active: boolean; p_reason: string; p_user_id: string }
        Returns: Json
      }
      set_user_kitchen_access_v1: {
        Args: {
          p_enabled: boolean
          p_reason: string
          p_section_ids: string[]
          p_user_profile_id: string
        }
        Returns: boolean
      }
      set_user_permission_override_v1: {
        Args: {
          p_expires_at?: string
          p_granted: boolean
          p_permission_code: string
          p_reason: string
          p_user_profile_id: string
        }
        Returns: boolean
      }
      settle_outstanding_by_payroll_v1: {
        Args: {
          p_approver_id?: string
          p_approver_pin?: string
          p_customer_id: string
          p_employee_id: string
          p_entry_date: string
          p_idempotency_key: string
          p_manager_pin: string
          p_note: string
          p_order_ids: string[]
        }
        Returns: Json
      }
      settle_pos_outstanding_v2: {
        Args: {
          p_amount: number
          p_expected_paid?: number
          p_idempotency_key: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_order_id: string
          p_session_id?: string
        }
        Returns: Json
      }
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      sign_zreport_v3: {
        Args: { p_manager_pin: string; p_zreport_id: string }
        Returns: Json
      }
      skip:
        | { Args: { "": string }; Returns: string }
        | { Args: { how_many: number; why: string }; Returns: string }
      soft_delete_customer: {
        Args: { p_customer_id: string; p_reason?: string }
        Returns: undefined
      }
      start_po_correction_v1: {
        Args: {
          p_idempotency_key: string
          p_manager_pin: string
          p_po_id: string
          p_reason: string
        }
        Returns: Json
      }
      storage_path_to_expense_id: { Args: { p_name: string }; Returns: string }
      storage_path_to_po_id_v1: { Args: { p_path: string }; Returns: string }
      submit_display_count_remarks_v1: {
        Args: {
          p_business_day: string
          p_idempotency_key: string
          p_remarks: Json
        }
        Returns: Json
      }
      submit_display_day_closing_v2: {
        Args: {
          p_business_day: string
          p_idempotency_key: string
          p_items: Json
        }
        Returns: Json
      }
      submit_display_day_closing_v3: {
        Args: {
          p_business_day: string
          p_idempotency_key: string
          p_items: Json
        }
        Returns: Json
      }
      submit_display_day_closing_v4: {
        Args: {
          p_business_day: string
          p_idempotency_key: string
          p_items: Json
        }
        Returns: Json
      }
      submit_display_day_closing_v5: {
        Args: {
          p_business_day: string
          p_idempotency_key: string
          p_items: Json
        }
        Returns: Json
      }
      submit_expense_v4: {
        Args: { p_expense_id: string; p_idempotency_key?: string }
        Returns: Json
      }
      submit_stock_declaration_v3: {
        Args: {
          p_idempotency_key: string
          p_operation: string
          p_product_id: string
          p_quantity: number
          p_reason: string
          p_waste_reason?: Database["public"]["Enums"]["waste_reason"]
        }
        Returns: Json
      }
      submit_stock_declaration_v4: {
        Args: {
          p_idempotency_key: string
          p_operation: string
          p_product_id: string
          p_quantity: number
          p_reason: string
          p_waste_reason?: Database["public"]["Enums"]["waste_reason"]
        }
        Returns: Json
      }
      submit_stock_declaration_v5: {
        Args: {
          p_idempotency_key: string
          p_operation: string
          p_product_id: string
          p_quantity: number
          p_reason: string
          p_waste_reason?: Database["public"]["Enums"]["waste_reason"]
        }
        Returns: Json
      }
      throws_ok: { Args: { "": string }; Returns: string }
      todo:
        | { Args: { how_many: number }; Returns: boolean[] }
        | { Args: { how_many: number; why: string }; Returns: boolean[] }
        | { Args: { why: string }; Returns: boolean[] }
        | { Args: { how_many: number; why: string }; Returns: boolean[] }
      todo_end: { Args: Record<PropertyKey, never>; Returns: boolean[] }
      todo_start:
        | { Args: Record<PropertyKey, never>; Returns: boolean[] }
        | { Args: { "": string }; Returns: boolean[] }
      touch_user_session_v1: {
        Args: { p_session_id: string }
        Returns: boolean
      }
      transfer_order_table_v1: {
        Args: { p_order_id: string; p_to_table: string }
        Returns: Json
      }
      undo_shift_close_v2: {
        Args: { p_manager_pin: string; p_reason?: string; p_session_id: string }
        Returns: Json
      }
      update_account_active_v1: {
        Args: { p_account_id: string; p_is_active: boolean }
        Returns: Json
      }
      update_accounting_mapping_v2: {
        Args: {
          p_account_code: string
          p_is_active: boolean
          p_mapping_key: string
          p_reason: string
        }
        Returns: undefined
      }
      update_b2b_pickup_v4: {
        Args: {
          p_mark_delivered?: boolean
          p_order_id: string
          p_pickup_date?: string
        }
        Returns: Json
      }
      update_b2b_settings_v1: { Args: { p_patch: Json }; Returns: Json }
      update_category_v2: {
        Args: { p_category_id: string; p_patch: Json }
        Returns: Json
      }
      update_cost_price_v1: {
        Args: {
          p_idempotency_key?: string
          p_new_cost: number
          p_product_id: string
          p_reason: string
        }
        Returns: Json
      }
      update_customer_category_v1: {
        Args: {
          p_color: string
          p_discount_percentage: number
          p_icon: string
          p_id: string
          p_is_default: boolean
          p_loyalty_enabled: boolean
          p_name: string
          p_points_multiplier: number
          p_price_modifier_type: Database["public"]["Enums"]["price_modifier_type"]
          p_slug: string
        }
        Returns: {
          color: string | null
          created_at: string
          deleted_at: string | null
          discount_percentage: number
          icon: string | null
          id: string
          is_active: boolean
          is_default: boolean
          loyalty_enabled: boolean
          name: string
          points_multiplier: number
          price_modifier_type: Database["public"]["Enums"]["price_modifier_type"]
          slug: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "customer_categories"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_customer_credit_terms_v1: {
        Args: { p_customer_id: string; p_patch: Json }
        Returns: Json
      }
      update_customer_v1: {
        Args: { p_customer_id: string; p_patch: Json }
        Returns: Json
      }
      update_expense_category_v1: {
        Args: {
          p_account_id: string
          p_category_id: string
          p_description: string
          p_is_active: boolean
          p_name: string
        }
        Returns: undefined
      }
      update_invoice_print_template_v1: {
        Args: { p_expected_revision: number; p_settings: Json }
        Returns: {
          business_name: string
          contact_text: string
          density: Database["public"]["Enums"]["invoice_print_density"]
          footer_message: string
          heading: string
          id: boolean
          margin_bottom_mm: number
          margin_left_mm: number
          margin_right_mm: number
          margin_top_mm: number
          offset_x_mm: number
          offset_y_mm: number
          paper_height_mm: number
          paper_width_mm: number
          payment_instructions: string
          revision: number
          show_contact: boolean
          show_due_date: boolean
          show_logo: boolean
          show_unit_prices: boolean
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "invoice_print_templates"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_lan_heartbeat_v3: {
        Args: { p_device_codes: string[] }
        Returns: {
          code: string
        }[]
      }
      update_order_item_qty_v7: {
        Args: {
          p_auth_id?: string
          p_idempotency_key: string
          p_order_item_id: string
          p_qty: number
          p_waste_qty?: number
          p_waste_reason?: string
        }
        Returns: Json
      }
      update_product_v6: {
        Args: { p_patch: Json; p_product_id: string }
        Returns: Json
      }
      update_purchase_order_v4: {
        Args: { p_patch: Json; p_po_id: string }
        Returns: Json
      }
      update_restaurant_table_v1: {
        Args: {
          p_id: string
          p_is_active: boolean
          p_name: string
          p_seats: number
          p_section_id: string
          p_sort_order: number
        }
        Returns: {
          created_at: string
          deleted_at: string | null
          grid_x: number | null
          grid_y: number | null
          id: string
          is_active: boolean
          name: string
          seats: number
          section_id: string | null
          sort_order: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "restaurant_tables"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_role_session_timeout_v2: {
        Args: { p_minutes: number; p_role_code: string }
        Returns: boolean
      }
      update_table_section_v1: {
        Args: {
          p_id: string
          p_is_active: boolean
          p_name: string
          p_sort_order: number
        }
        Returns: {
          created_at: string
          deleted_at: string | null
          id: string
          is_active: boolean
          name: string
          sort_order: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "table_sections"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_user_profile_v2: {
        Args: {
          p_employee_code: string
          p_full_name: string
          p_user_id: string
        }
        Returns: undefined
      }
      update_user_role_v2: {
        Args: { p_new_role_code: string; p_reason: string; p_user_id: string }
        Returns: Json
      }
      update_variant_v2: {
        Args: { p_patch: Json; p_variant_id: string }
        Returns: string
      }
      upsert_combo_v3: {
        Args: { p_combo: Json; p_idempotency_key?: string }
        Returns: Json
      }
      upsert_customer_product_price_v1: {
        Args: { p_customer_id: string; p_price: number; p_product_id: string }
        Returns: {
          created_at: string
          customer_id: string
          price: number
          product_id: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "customer_product_prices"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      upsert_product_category_price_v1: {
        Args: { p_category_id: string; p_price: number; p_product_id: string }
        Returns: {
          created_at: string
          customer_category_id: string
          price: number
          product_id: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "product_category_prices"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      upsert_product_modifiers_v3: {
        Args: { p_groups: Json; p_product_id: string }
        Returns: Json
      }
      upsert_recipe_v2: {
        Args: {
          p_baker_percentage?: number
          p_is_baker_percentage?: boolean
          p_material_id: string
          p_notes?: string
          p_product_id: string
          p_quantity: number
          p_unit: string
        }
        Returns: string
      }
      upsert_section_v2: { Args: { p_payload: Json }; Returns: Json }
      validate_b2b_credit_limit_v2: {
        Args: { p_customer_id: string; p_order_amount: number }
        Returns: Json
      }
      validate_opname_v2: { Args: { p_count_id: string }; Returns: Json }
      verify_login_pin_v1: {
        Args: { p_ip: string; p_pin: string; p_user_id: string }
        Returns: Json
      }
      verify_user_pin: {
        Args: { p_pin: string; p_user_id: string }
        Returns: boolean
      }
      void_b2b_payment_v1: {
        Args: {
          p_idempotency_key: string
          p_manager_pin: string
          p_payment_id: string
          p_reason: string
        }
        Returns: Json
      }
      void_order_rpc_v13: {
        Args: {
          p_acting_auth_user_id: string
          p_authorized_by: string
          p_idempotency_key?: string
          p_order_id: string
          p_reason: string
        }
        Returns: Json
      }
      void_order_rpc_v15: {
        Args: {
          p_acting_auth_user_id: string
          p_authorized_by: string
          p_idempotency_key?: string
          p_order_id: string
          p_reason: string
          p_refund_source?: string
          p_session_id?: string
        }
        Returns: Json
      }
      void_zreport_v3: {
        Args: { p_manager_pin: string; p_reason: string; p_zreport_id: string }
        Returns: Json
      }
      waste_display_stock_v5: {
        Args: {
          p_idempotency_key?: string
          p_note?: string
          p_product_id: string
          p_quantity: number
          p_waste_reason: Database["public"]["Enums"]["waste_reason"]
        }
        Returns: Json
      }
      waste_display_stock_v6: {
        Args: {
          p_idempotency_key?: string
          p_note?: string
          p_product_id: string
          p_quantity: number
          p_waste_reason: Database["public"]["Enums"]["waste_reason"]
        }
        Returns: Json
      }
      waste_stock_v5: {
        Args: {
          p_idempotency_key?: string
          p_note?: string
          p_product_id: string
          p_quantity: number
          p_waste_reason: Database["public"]["Enums"]["waste_reason"]
        }
        Returns: Json
      }
    }
    Enums: {
      cash_flow_section: "operating" | "investing" | "financing" | "none"
      customer_type: "retail" | "b2b"
      discount_template_type: "percentage" | "fixed_amount"
      display_count_mode: "required" | "optional" | "excluded"
      display_day_end_rule: "keep" | "discard" | "freeze" | "delight_reserve"
      display_feed: "production" | "manual"
      display_movement_type:
        | "stock_in"
        | "sale"
        | "return_to_kitchen"
        | "waste"
        | "adjustment"
        | "production_in"
        | "count_adjustment"
        | "freeze"
        | "reserve_transfer"
      fixed_asset_depreciation_status: "posted" | "refused"
      fixed_asset_disposal_reason: "sale" | "breakage" | "scrap"
      fixed_asset_origin: "expense" | "opening"
      fixed_asset_status: "active" | "disposed"
      fixed_asset_tax_group: "group_1" | "group_2"
      fixed_asset_type: "equipment" | "production_machine"
      invoice_print_density: "comfortable" | "compact"
      loyalty_txn_type: "earn" | "redeem" | "adjust" | "refund"
      modifier_group_type: "single_select" | "multi_select"
      movement_type:
        | "sale"
        | "sale_void"
        | "production"
        | "purchase"
        | "waste"
        | "adjustment"
        | "transfer_in"
        | "transfer_out"
        | "production_in"
        | "production_out"
        | "adjustment_in"
        | "adjustment_out"
        | "opname_in"
        | "opname_out"
        | "incoming"
        | "purchase_return"
        | "reservation_hold"
        | "reservation_release"
        | "cost_price_correction"
      order_status:
        | "draft"
        | "paid"
        | "voided"
        | "pending_payment"
        | "completed"
        | "b2b_pending"
      order_type: "dine_in" | "take_out" | "delivery" | "b2b"
      payment_method:
        | "cash"
        | "card"
        | "qris"
        | "edc"
        | "transfer"
        | "store_credit"
        | "gopay"
        | "ovo"
        | "dana"
      pos_event_type:
        | "order_opened"
        | "order_type_changed"
        | "table_assigned"
        | "table_transferred"
        | "item_added"
        | "item_qty_changed"
        | "item_removed_pre_fire"
        | "item_voided_post_fire"
        | "discount_applied"
        | "discount_removed"
        | "note_added"
        | "sent_to_kitchen"
        | "kitchen_bumped"
        | "kitchen_recalled"
        | "order_held"
        | "order_resumed"
        | "payment_started"
        | "payment_method_selected"
        | "payment_completed"
        | "payment_failed"
        | "change_given"
        | "receipt_printed"
        | "receipt_reprinted"
        | "refund_issued"
        | "sale_completed"
        | "session_opened"
        | "session_closed"
        | "cash_drawer_opened"
        | "paid_in"
        | "paid_out"
        | "manager_pin_used"
        | "login"
        | "logout"
        | "device_switch"
        | "offline_intent_quarantined"
      price_modifier_type:
        | "retail"
        | "wholesale"
        | "discount_percentage"
        | "custom"
      promotion_scope: "cart" | "product" | "category"
      promotion_type:
        | "percentage"
        | "fixed_amount"
        | "bogo"
        | "free_product"
        | "threshold"
        | "bundle"
      shift_status: "open" | "closed"
      stock_bucket: "all" | "low" | "zero" | "negative" | "untracked"
      stock_declaration_source:
        | "staff"
        | "delight_reserve_expiry"
        | "closing_rule"
      variant_axis_type: "flavor" | "size" | "format"
      waste_reason:
        | "mis_baked"
        | "poor_proofing"
        | "cosmetic"
        | "demo"
        | "recipe_test"
        | "tasting"
        | "expired"
        | "leftover"
        | "damaged"
        | "other"
      z_report_status: "draft" | "signed" | "voided"
    }
    CompositeTypes: {
      _time_trial_type: {
        a_time: number | null
      }
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      cash_flow_section: ["operating", "investing", "financing", "none"],
      customer_type: ["retail", "b2b"],
      discount_template_type: ["percentage", "fixed_amount"],
      display_count_mode: ["required", "optional", "excluded"],
      display_day_end_rule: ["keep", "discard", "freeze", "delight_reserve"],
      display_feed: ["production", "manual"],
      display_movement_type: [
        "stock_in",
        "sale",
        "return_to_kitchen",
        "waste",
        "adjustment",
        "production_in",
        "count_adjustment",
        "freeze",
        "reserve_transfer",
      ],
      fixed_asset_depreciation_status: ["posted", "refused"],
      fixed_asset_disposal_reason: ["sale", "breakage", "scrap"],
      fixed_asset_origin: ["expense", "opening"],
      fixed_asset_status: ["active", "disposed"],
      fixed_asset_tax_group: ["group_1", "group_2"],
      fixed_asset_type: ["equipment", "production_machine"],
      invoice_print_density: ["comfortable", "compact"],
      loyalty_txn_type: ["earn", "redeem", "adjust", "refund"],
      modifier_group_type: ["single_select", "multi_select"],
      movement_type: [
        "sale",
        "sale_void",
        "production",
        "purchase",
        "waste",
        "adjustment",
        "transfer_in",
        "transfer_out",
        "production_in",
        "production_out",
        "adjustment_in",
        "adjustment_out",
        "opname_in",
        "opname_out",
        "incoming",
        "purchase_return",
        "reservation_hold",
        "reservation_release",
        "cost_price_correction",
      ],
      order_status: [
        "draft",
        "paid",
        "voided",
        "pending_payment",
        "completed",
        "b2b_pending",
      ],
      order_type: ["dine_in", "take_out", "delivery", "b2b"],
      payment_method: [
        "cash",
        "card",
        "qris",
        "edc",
        "transfer",
        "store_credit",
        "gopay",
        "ovo",
        "dana",
      ],
      pos_event_type: [
        "order_opened",
        "order_type_changed",
        "table_assigned",
        "table_transferred",
        "item_added",
        "item_qty_changed",
        "item_removed_pre_fire",
        "item_voided_post_fire",
        "discount_applied",
        "discount_removed",
        "note_added",
        "sent_to_kitchen",
        "kitchen_bumped",
        "kitchen_recalled",
        "order_held",
        "order_resumed",
        "payment_started",
        "payment_method_selected",
        "payment_completed",
        "payment_failed",
        "change_given",
        "receipt_printed",
        "receipt_reprinted",
        "refund_issued",
        "sale_completed",
        "session_opened",
        "session_closed",
        "cash_drawer_opened",
        "paid_in",
        "paid_out",
        "manager_pin_used",
        "login",
        "logout",
        "device_switch",
        "offline_intent_quarantined",
      ],
      price_modifier_type: [
        "retail",
        "wholesale",
        "discount_percentage",
        "custom",
      ],
      promotion_scope: ["cart", "product", "category"],
      promotion_type: [
        "percentage",
        "fixed_amount",
        "bogo",
        "free_product",
        "threshold",
        "bundle",
      ],
      shift_status: ["open", "closed"],
      stock_bucket: ["all", "low", "zero", "negative", "untracked"],
      stock_declaration_source: [
        "staff",
        "delight_reserve_expiry",
        "closing_rule",
      ],
      variant_axis_type: ["flavor", "size", "format"],
      waste_reason: [
        "mis_baked",
        "poor_proofing",
        "cosmetic",
        "demo",
        "recipe_test",
        "tasting",
        "expired",
        "leftover",
        "damaged",
        "other",
      ],
      z_report_status: ["draft", "signed", "voided"],
    },
  },
} as const
