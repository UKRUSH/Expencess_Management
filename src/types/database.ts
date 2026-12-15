/**
 * GENERATED FILE: do not edit by hand. Run `npm run db:types`.
 * Source: db/migrations (introspected with scripts/db/generate-types.mjs).
 *
 * bigint (int8) columns are `string`: the Neon/pg drivers return them as exact
 * decimal strings. Convert money with minorFromJson() (src/lib/money).
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      accounts: {
        Row: {
          archived_at: string | null
          created_at: string
          id: string
          ledger_id: string
          name: string
          opening_balance_minor: string
          opening_date: string
          type: string
          updated_at: string
          version: number
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          id?: string
          ledger_id: string
          name: string
          opening_balance_minor?: string
          opening_date: string
          type: string
          updated_at?: string
          version?: number
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          id?: string
          ledger_id?: string
          name?: string
          opening_balance_minor?: string
          opening_date?: string
          type?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "accounts_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "ledgers"
            referencedColumns: ["id"]
          },
        ]
      }
      app_users: {
        Row: {
          created_at: string
          disabled_at: string | null
          email: string
          id: string
          session_version: number
        }
        Insert: {
          created_at?: string
          disabled_at?: string | null
          email: string
          id: string
          session_version?: number
        }
        Update: {
          created_at?: string
          disabled_at?: string | null
          email?: string
          id?: string
          session_version?: number
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          after_data: Json | null
          before_data: Json | null
          created_at: string
          entity_id: string
          entity_type: string
          id: string
          ledger_id: string | null
          reason: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          entity_id: string
          entity_type: string
          id?: never
          ledger_id?: string | null
          reason?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          after_data?: Json | null
          before_data?: Json | null
          created_at?: string
          entity_id?: string
          entity_type?: string
          id?: never
          ledger_id?: string | null
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_logs_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "ledgers"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          archived_at: string | null
          created_at: string
          id: string
          kind: string
          ledger_id: string
          name: string
          updated_at: string
          version: number
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          id?: string
          kind: string
          ledger_id: string
          name: string
          updated_at?: string
          version?: number
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          id?: string
          kind?: string
          ledger_id?: string
          name?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "categories_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "ledgers"
            referencedColumns: ["id"]
          },
        ]
      }
      idempotency_requests: {
        Row: {
          actor_id: string
          created_at: string
          ledger_id: string
          operation: string
          payload_hash: string
          request_id: string
          resource_id: string
        }
        Insert: {
          actor_id: string
          created_at?: string
          ledger_id: string
          operation: string
          payload_hash: string
          request_id: string
          resource_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          ledger_id?: string
          operation?: string
          payload_hash?: string
          request_id?: string
          resource_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "idempotency_requests_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "idempotency_requests_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "ledgers"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_members: {
        Row: {
          created_at: string
          ledger_id: string
          role: string
          user_id: string
        }
        Insert: {
          created_at?: string
          ledger_id: string
          role?: string
          user_id: string
        }
        Update: {
          created_at?: string
          ledger_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ledger_members_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "ledgers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      ledgers: {
        Row: {
          archived_at: string | null
          created_at: string
          currency: string
          id: string
          kind: string
          name: string
          updated_at: string
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          currency?: string
          id?: string
          kind: string
          name: string
          updated_at?: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          currency?: string
          id?: string
          kind?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string
          id: string
          language: string
          theme: string
          timezone: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          display_name?: string
          id: string
          language?: string
          theme?: string
          timezone?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
          language?: string
          theme?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_id_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      transactions: {
        Row: {
          account_id: string
          amount_minor: string
          category_id: string
          category_name_snapshot: string
          client_request_id: string
          created_at: string
          created_by: string
          id: string
          ledger_id: string
          notes: string | null
          payment_method: string | null
          reference: string | null
          status: string
          title: string | null
          transaction_date: string
          type: string
          updated_at: string
          version: number
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        Insert: {
          account_id: string
          amount_minor: string
          category_id: string
          category_name_snapshot: string
          client_request_id: string
          created_at?: string
          created_by: string
          id?: string
          ledger_id: string
          notes?: string | null
          payment_method?: string | null
          reference?: string | null
          status?: string
          title?: string | null
          transaction_date: string
          type: string
          updated_at?: string
          version?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          account_id?: string
          amount_minor?: string
          category_id?: string
          category_name_snapshot?: string
          client_request_id?: string
          created_at?: string
          created_by?: string
          id?: string
          ledger_id?: string
          notes?: string | null
          payment_method?: string | null
          reference?: string | null
          status?: string
          title?: string | null
          transaction_date?: string
          type?: string
          updated_at?: string
          version?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transactions_account_same_ledger_fkey"
            columns: ["ledger_id", "account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["ledger_id", "id"]
          },
          {
            foreignKeyName: "transactions_category_same_ledger_kind_fkey"
            columns: ["ledger_id", "category_id", "type"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["ledger_id", "id", "kind"]
          },
          {
            foreignKeyName: "transactions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "ledgers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      transfers: {
        Row: {
          amount_minor: string
          client_request_id: string
          created_at: string
          created_by: string
          from_account_id: string
          id: string
          ledger_id: string
          notes: string | null
          status: string
          to_account_id: string
          transfer_date: string
          updated_at: string
          version: number
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        Insert: {
          amount_minor: string
          client_request_id: string
          created_at?: string
          created_by: string
          from_account_id: string
          id?: string
          ledger_id: string
          notes?: string | null
          status?: string
          to_account_id: string
          transfer_date: string
          updated_at?: string
          version?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          amount_minor?: string
          client_request_id?: string
          created_at?: string
          created_by?: string
          from_account_id?: string
          id?: string
          ledger_id?: string
          notes?: string | null
          status?: string
          to_account_id?: string
          transfer_date?: string
          updated_at?: string
          version?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "transfers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfers_from_account_same_ledger_fkey"
            columns: ["ledger_id", "from_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["ledger_id", "id"]
          },
          {
            foreignKeyName: "transfers_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "ledgers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfers_to_account_same_ledger_fkey"
            columns: ["ledger_id", "to_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["ledger_id", "id"]
          },
          {
            foreignKeyName: "transfers_voided_by_fkey"
            columns: ["voided_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type PublicSchema = Database["public"]

export type Tables<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Row"]
export type TablesInsert<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Insert"]
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> =
  PublicSchema["Tables"][T]["Update"]
