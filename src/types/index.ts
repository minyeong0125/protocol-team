export interface Profile {
  id: string
  email: string
  name: string | null
  created_at: string
}

export interface Team {
  id: string
  name: string
  invite_code: string
  threshold: number      // t
  total_members: number  // n
  created_by: string
  created_at: string
}

export interface TeamMember {
  id: string
  team_id: string
  user_id: string
  member_index: number
  public_key_share: string | null
  has_key_share: boolean
  joined_at: string
  // join
  profiles?: Profile
}

export interface FileRecord {
  id: string
  team_id: string
  uploaded_by: string
  file_name: string
  file_size: number | null
  storage_path: string
  encrypted_aes_key: string
  iv: string
  created_at: string
  // join
  profiles?: Profile
}

export interface DecryptRequest {
  id: string
  file_id: string
  team_id: string
  requested_by: string
  status: 'pending' | 'approved' | 'rejected' | 'completed'
  created_at: string
  // join
  files?: FileRecord
  profiles?: Profile
}

export interface DecryptApproval {
  id: string
  request_id: string
  user_id: string
  partial_decryption: string | null
  approved_at: string
}
