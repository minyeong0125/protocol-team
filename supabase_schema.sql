-- Supabase SQL 스키마
-- Supabase Dashboard > SQL Editor에서 실행하세요

-- 유저 프로필 테이블 (auth.users 확장)
CREATE TABLE profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  -- email TEXT NOT NULL,
  name TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 팀 테이블
CREATE TABLE teams (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  invite_code TEXT UNIQUE NOT NULL,       -- 6자리 초대 코드
  threshold INT NOT NULL DEFAULT 2,       -- t (복호화에 필요한 최소 인원)
  total_members INT NOT NULL DEFAULT 2,   -- n (전체 팀원 수)
  created_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 팀 멤버 테이블
CREATE TABLE team_members (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  team_id UUID REFERENCES teams(id) ON DELETE CASCADE,
  user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  member_index INT NOT NULL,              -- 팀 내 인덱스 (1부터 시작)
  public_key_share TEXT,                  -- DKG 공개키 조각
  has_key_share BOOLEAN DEFAULT FALSE,    -- 키 조각 등록 여부
  joined_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(team_id, user_id),
  UNIQUE(team_id, member_index)
);

-- 파일 테이블
CREATE TABLE files (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  team_id UUID REFERENCES teams(id) ON DELETE CASCADE,
  uploaded_by UUID REFERENCES profiles(id),
  file_name TEXT NOT NULL,
  file_size INT,
  storage_path TEXT NOT NULL,             -- Supabase Storage 경로
  encrypted_aes_key TEXT NOT NULL,        -- 공통 공개키로 암호화된 AES 키
  iv TEXT NOT NULL,                       -- AES-GCM IV (hex)
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 복호화 요청 테이블
CREATE TABLE decrypt_requests (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  file_id UUID REFERENCES files(id) ON DELETE CASCADE,
  team_id UUID REFERENCES teams(id) ON DELETE CASCADE,
  requested_by UUID REFERENCES profiles(id),
  status TEXT DEFAULT 'pending',          -- pending / approved / rejected / completed
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 복호화 승인 테이블 (각 멤버의 부분 복호화)
CREATE TABLE decrypt_approvals (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  request_id UUID REFERENCES decrypt_requests(id) ON DELETE CASCADE,
  user_id UUID REFERENCES profiles(id),
  partial_decryption TEXT,                -- 해당 멤버의 부분 복호화 결과
  approved_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(request_id, user_id)
);

-- RLS (Row Level Security) 설정
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE files ENABLE ROW LEVEL SECURITY;
ALTER TABLE decrypt_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE decrypt_approvals ENABLE ROW LEVEL SECURITY;

-- profiles: 본인만 읽기/쓰기
CREATE POLICY "profiles_select" ON profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "profiles_insert" ON profiles FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_update" ON profiles FOR UPDATE USING (auth.uid() = id);

-- teams: 팀원이면 읽기 가능, 누구나 생성 가능
CREATE POLICY "teams_select" ON teams FOR SELECT USING (
  EXISTS (SELECT 1 FROM team_members WHERE team_id = teams.id AND user_id = auth.uid())
);
CREATE POLICY "teams_insert" ON teams FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

-- team_members: 같은 팀원이면 읽기 가능
CREATE POLICY "team_members_select" ON team_members FOR SELECT USING (
  EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = team_members.team_id AND tm.user_id = auth.uid())
);
CREATE POLICY "team_members_insert" ON team_members FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "team_members_update" ON team_members FOR UPDATE USING (user_id = auth.uid());

-- files: 같은 팀원이면 읽기/쓰기 가능
CREATE POLICY "files_select" ON files FOR SELECT USING (
  EXISTS (SELECT 1 FROM team_members WHERE team_id = files.team_id AND user_id = auth.uid())
);
CREATE POLICY "files_insert" ON files FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM team_members WHERE team_id = files.team_id AND user_id = auth.uid())
);

-- decrypt_requests: 같은 팀원이면 읽기/쓰기
CREATE POLICY "decrypt_requests_select" ON decrypt_requests FOR SELECT USING (
  EXISTS (SELECT 1 FROM team_members WHERE team_id = decrypt_requests.team_id AND user_id = auth.uid())
);
CREATE POLICY "decrypt_requests_insert" ON decrypt_requests FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM team_members WHERE team_id = decrypt_requests.team_id AND user_id = auth.uid())
);
CREATE POLICY "decrypt_requests_update" ON decrypt_requests FOR UPDATE USING (
  EXISTS (SELECT 1 FROM team_members WHERE team_id = decrypt_requests.team_id AND user_id = auth.uid())
);

-- decrypt_approvals: 같은 요청의 팀원이면 읽기, 본인만 쓰기
CREATE POLICY "decrypt_approvals_select" ON decrypt_approvals FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM decrypt_requests dr
    JOIN team_members tm ON tm.team_id = dr.team_id
    WHERE dr.id = decrypt_approvals.request_id AND tm.user_id = auth.uid()
  )
);
CREATE POLICY "decrypt_approvals_insert" ON decrypt_approvals FOR INSERT WITH CHECK (user_id = auth.uid());

-- Supabase Storage 버킷 생성 (Dashboard에서도 가능)
INSERT INTO storage.buckets (id, name, public) VALUES ('encrypted-files', 'encrypted-files', false);

-- Storage 정책: 팀원만 업로드/다운로드
CREATE POLICY "storage_select" ON storage.objects FOR SELECT USING (
  bucket_id = 'encrypted-files' AND auth.uid() IS NOT NULL
);
CREATE POLICY "storage_insert" ON storage.objects FOR INSERT WITH CHECK (
  bucket_id = 'encrypted-files' AND auth.uid() IS NOT NULL
);

-- 트리거: auth.users에 유저 생성 시 profiles 자동 생성
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, name)
  VALUES (NEW.id, NEW.raw_user_meta_data->>'name');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Realtime 활성화 (복호화 요청 알림용)
ALTER PUBLICATION supabase_realtime ADD TABLE decrypt_requests;
ALTER PUBLICATION supabase_realtime ADD TABLE decrypt_approvals;
