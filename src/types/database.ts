export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type ChargeStatus =
  | 'CREATING'
  | 'AWAITING_PAYMENT'
  | 'CONFIRMED'
  | 'EXPIRED'
  | 'FAILED'
  | 'CANCELLED'
  | 'UNDER_REVIEW';

export type SplitMode = 'EQUAL' | 'CUSTOM' | 'FREE';

export type BillStatus = 'OPEN' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED' | 'EXPIRED';

export type BankAccountEntityType = 'PERSON' | 'BUSINESS';

export type BankAccountCodiStatus = 'PENDING' | 'PROCESSING' | 'ACTIVE' | 'ERROR';

export type BankAccountMode = 'API_KEY_DEFAULT' | 'REGISTERED_BANK_ACCOUNT';

export interface Database {
  public: {
    Tables: {
      merchants: {
        Row: {
          id: string;
          name: string;
          owner_name: string | null;
          phone: string | null;
          clabe: string | null;
          bank_name: string | null;
          notifications_enabled: boolean;
          voice_announcements_enabled: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          name: string;
          owner_name?: string | null;
          phone?: string | null;
          clabe?: string | null;
          bank_name?: string | null;
          notifications_enabled?: boolean;
          voice_announcements_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          owner_name?: string | null;
          phone?: string | null;
          clabe?: string | null;
          bank_name?: string | null;
          notifications_enabled?: boolean;
          voice_announcements_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      merchant_bank_accounts: {
        Row: {
          merchant_id: string;
          pey_bank_account_id: string;
          alias: string;
          legal_name: string;
          clabe: string;
          bank_name: string | null;
          entity_type: BankAccountEntityType;
          tax_id: string | null;
          codi_status: BankAccountCodiStatus;
          error_message: string | null;
          registered_at: string;
          activated_at: string | null;
          updated_at: string;
        };
        Insert: {
          merchant_id: string;
          pey_bank_account_id: string;
          alias: string;
          legal_name: string;
          clabe: string;
          bank_name?: string | null;
          entity_type: BankAccountEntityType;
          tax_id?: string | null;
          codi_status?: BankAccountCodiStatus;
          error_message?: string | null;
          registered_at?: string;
          activated_at?: string | null;
          updated_at?: string;
        };
        Update: {
          merchant_id?: string;
          pey_bank_account_id?: string;
          alias?: string;
          legal_name?: string;
          clabe?: string;
          bank_name?: string | null;
          entity_type?: BankAccountEntityType;
          tax_id?: string | null;
          codi_status?: BankAccountCodiStatus;
          error_message?: string | null;
          registered_at?: string;
          activated_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'merchant_bank_accounts_merchant_id_fkey';
            columns: ['merchant_id'];
            isOneToOne: true;
            referencedRelation: 'merchants';
            referencedColumns: ['id'];
          },
        ];
      };
      merchant_pey_configs: {
        Row: {
          merchant_id: string;
          webhook_token_hash: string | null;
          webhook_url: string | null;
          bank_account_mode: BankAccountMode;
          pey_api_key_configured: boolean;
          pey_webhook_secret_configured: boolean;
          pey_connectivity_ok: boolean;
          pey_connectivity_message: string | null;
          pey_connectivity_checked_at: string | null;
          codi_enabled: boolean;
          onboarding_step: number;
          last_webhook_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          merchant_id: string;
          webhook_token_hash?: string | null;
          webhook_url?: string | null;
          bank_account_mode?: BankAccountMode;
          pey_api_key_configured?: boolean;
          pey_webhook_secret_configured?: boolean;
          pey_connectivity_ok?: boolean;
          pey_connectivity_message?: string | null;
          pey_connectivity_checked_at?: string | null;
          codi_enabled?: boolean;
          onboarding_step?: number;
          last_webhook_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          merchant_id?: string;
          webhook_token_hash?: string | null;
          webhook_url?: string | null;
          bank_account_mode?: BankAccountMode;
          pey_api_key_configured?: boolean;
          pey_webhook_secret_configured?: boolean;
          pey_connectivity_ok?: boolean;
          pey_connectivity_message?: string | null;
          pey_connectivity_checked_at?: string | null;
          codi_enabled?: boolean;
          onboarding_step?: number;
          last_webhook_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'merchant_pey_configs_merchant_id_fkey';
            columns: ['merchant_id'];
            isOneToOne: true;
            referencedRelation: 'merchants';
            referencedColumns: ['id'];
          },
        ];
      };
      categories: {
        Row: {
          id: string;
          merchant_id: string;
          name: string;
          description: string | null;
          image_url: string | null;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          merchant_id: string;
          name: string;
          description?: string | null;
          image_url?: string | null;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          merchant_id?: string;
          name?: string;
          description?: string | null;
          image_url?: string | null;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'categories_merchant_id_fkey';
            columns: ['merchant_id'];
            isOneToOne: false;
            referencedRelation: 'merchants';
            referencedColumns: ['id'];
          },
        ];
      };
      products: {
        Row: {
          id: string;
          merchant_id: string;
          name: string;
          price_cents: number;
          description: string | null;
          category: string;
          category_id: string | null;
          image_url: string | null;
          active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          merchant_id: string;
          name: string;
          price_cents: number;
          description?: string | null;
          category?: string;
          category_id?: string | null;
          image_url?: string | null;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          merchant_id?: string;
          name?: string;
          price_cents?: number;
          description?: string | null;
          category?: string;
          category_id?: string | null;
          image_url?: string | null;
          active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'products_merchant_id_fkey';
            columns: ['merchant_id'];
            isOneToOne: false;
            referencedRelation: 'merchants';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'products_category_id_fkey';
            columns: ['category_id'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['id'];
          },
        ];
      };
      charges: {
        Row: {
          id: string;
          merchant_id: string;
          amount_cents: number;
          currency: string;
          concept: string;
          items: Json | null;
          status: ChargeStatus;
          idempotency_key: string;
          request_hash: string;
          pey_reference: string | null;
          pey_transaction_id: string | null;
          qr_payload: string | null;
          expires_at: string;
          paid_at: string | null;
          paid_after_expiry: boolean;
          failure_reason: string | null;
          last_checked_at: string | null;
          bill_id: string | null;
          participant_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          merchant_id: string;
          amount_cents: number;
          currency?: string;
          concept: string;
          items?: Json | null;
          status?: ChargeStatus;
          idempotency_key: string;
          request_hash: string;
          pey_reference?: string | null;
          pey_transaction_id?: string | null;
          qr_payload?: string | null;
          expires_at: string;
          paid_at?: string | null;
          paid_after_expiry?: boolean;
          failure_reason?: string | null;
          last_checked_at?: string | null;
          bill_id?: string | null;
          participant_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          merchant_id?: string;
          amount_cents?: number;
          currency?: string;
          concept?: string;
          items?: Json | null;
          status?: ChargeStatus;
          idempotency_key?: string;
          request_hash?: string;
          pey_reference?: string | null;
          pey_transaction_id?: string | null;
          qr_payload?: string | null;
          expires_at?: string;
          paid_at?: string | null;
          paid_after_expiry?: boolean;
          failure_reason?: string | null;
          last_checked_at?: string | null;
          bill_id?: string | null;
          participant_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'charges_merchant_id_fkey';
            columns: ['merchant_id'];
            isOneToOne: false;
            referencedRelation: 'merchants';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'charges_bill_id_fkey';
            columns: ['bill_id'];
            isOneToOne: false;
            referencedRelation: 'bills';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'charges_participant_id_fkey';
            columns: ['participant_id'];
            isOneToOne: false;
            referencedRelation: 'bill_participants';
            referencedColumns: ['id'];
          },
        ];
      };
      bills: {
        Row: {
          id: string;
          merchant_id: string;
          concept: string;
          items: Json | null;
          total_cents: number;
          split_mode: SplitMode;
          status: BillStatus;
          idempotency_key: string;
          request_hash: string;
          collected_cents: number;
          overpaid_cents: number;
          expires_at: string;
          closed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          merchant_id: string;
          concept: string;
          items?: Json | null;
          total_cents: number;
          split_mode: SplitMode;
          status?: BillStatus;
          idempotency_key: string;
          request_hash: string;
          collected_cents?: number;
          overpaid_cents?: number;
          expires_at: string;
          closed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          merchant_id?: string;
          concept?: string;
          items?: Json | null;
          total_cents?: number;
          split_mode?: SplitMode;
          status?: BillStatus;
          idempotency_key?: string;
          request_hash?: string;
          collected_cents?: number;
          overpaid_cents?: number;
          expires_at?: string;
          closed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'bills_merchant_id_fkey';
            columns: ['merchant_id'];
            isOneToOne: false;
            referencedRelation: 'merchants';
            referencedColumns: ['id'];
          },
        ];
      };
      bill_participants: {
        Row: {
          id: string;
          bill_id: string;
          position: number;
          label: string;
          share_cents: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          bill_id: string;
          position: number;
          label?: string;
          share_cents?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          bill_id?: string;
          position?: number;
          label?: string;
          share_cents?: number | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'bill_participants_bill_id_fkey';
            columns: ['bill_id'];
            isOneToOne: false;
            referencedRelation: 'bills';
            referencedColumns: ['id'];
          },
        ];
      };
      webhook_events: {
        Row: {
          id: string;
          webhook_id: string;
          type: string | null;
          payload: Json;
          received_at: string;
          processed_at: string | null;
          error: string | null;
        };
        Insert: {
          id?: string;
          webhook_id: string;
          type?: string | null;
          payload: Json;
          received_at?: string;
          processed_at?: string | null;
          error?: string | null;
        };
        Update: {
          id?: string;
          webhook_id?: string;
          type?: string | null;
          payload?: Json;
          received_at?: string;
          processed_at?: string | null;
          error?: string | null;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      apply_charge_transition: {
        Args: {
          p_charge_id: string;
          p_to: ChargeStatus;
          p_pey_reference?: string | null;
          p_pey_transaction_id?: string | null;
          p_qr_payload?: string | null;
          p_paid_at?: string | null;
          p_failure_reason?: string | null;
        };
        Returns: Database['public']['Tables']['charges']['Row'];
      };
      charges_today: {
        Args: Record<string, never>;
        Returns: Database['public']['Tables']['charges']['Row'][];
      };
      daily_summary: {
        Args: Record<string, never>;
        Returns: {
          total_confirmed_cents: number;
          count_confirmed: number;
        }[];
      };
      get_bill_detail: {
        Args: {
          p_bill_id: string;
        };
        Returns: Json;
      };
      get_open_bills_summary: {
        Args: {
          p_limit?: number;
        };
        Returns: {
          id: string;
          concept: string;
          items: Json | null;
          total_cents: number;
          split_mode: SplitMode;
          status: BillStatus;
          collected_cents: number;
          overpaid_cents: number;
          expires_at: string;
          closed_at: string | null;
          created_at: string;
          participants_count: number;
          paid_participants_count: number;
        }[];
      };
      sales_report: {
        Args: {
          p_range: string;
        };
        Returns: Json;
      };
      update_pos_category: {
        Args: {
          p_category_id: string;
          p_name: string;
          p_description?: string | null;
          p_image_url?: string | null;
          p_update_image?: boolean;
        };
        Returns: Database['public']['Tables']['categories']['Row'];
      };
      archive_pos_category: {
        Args: {
          p_category_id: string;
        };
        Returns: undefined;
      };
    };
    Enums: {
      charge_status: ChargeStatus;
      split_mode: SplitMode;
      bill_status: BillStatus;
    };
    CompositeTypes: Record<string, never>;
  };
}
