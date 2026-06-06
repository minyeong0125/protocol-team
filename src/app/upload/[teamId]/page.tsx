"use client";
import { useEffect, useState, useRef } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { encryptFile, combinePublicKeyShares } from "@/lib/crypto/bridge";
import { Team, TeamMember } from "@/types";

export default function UploadPage() {
  const router = useRouter();
  const params = useParams();
  const teamId = params.teamId as string;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState("");
  const [team, setTeam] = useState<Team | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [combinedPublicKey, setCombinedPublicKey] = useState("");

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (teamId) init();
  }, [teamId]);

  const init = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      router.push("/login");
      return;
    }
    setUserId(session.user.id);

    const { data: teamData } = await supabase
      .from("teams")
      .select("*")
      .eq("id", teamId)
      .single();
    setTeam(teamData);

    const { data: memberData } = await supabase
      .from("team_members")
      .select("*, profiles(name, email)")
      .eq("team_id", teamId)
      .order("member_index");
    setMembers(memberData || []);

    const shares =
      memberData
        ?.filter((m) => m.has_key_share && m.public_key_share)
        .map((m) => m.public_key_share!) || [];

    if (shares.length > 0) {
      setCombinedPublicKey(combinePublicKeyShares(shares));
    }

    setLoading(false);
  };

  const handleUpload = async () => {
    if (!selectedFile || !team || !combinedPublicKey) return;
    setUploading(true);
    setError("");

    try {
      setProgress("파일 읽는 중...");
      const arrayBuffer = await selectedFile.arrayBuffer();

      setProgress("AES-256-GCM으로 암호화 중...");
      const encrypted = await encryptFile(arrayBuffer, combinedPublicKey);

      setProgress("서버에 업로드 중...");
      const storagePath = `${teamId}/${Date.now()}_${encodeURIComponent(selectedFile.name)}.enc`;

      const { error: storageError } = await supabase.storage
        .from("encrypted-files")
        .upload(storagePath, encrypted.encryptedData, {
          contentType: "application/octet-stream",
        });

      if (storageError) throw storageError;

      setProgress("메타데이터 저장 중...");
      const { error: dbError } = await supabase.from("files").insert({
        team_id: teamId,
        uploaded_by: userId,
        file_name: selectedFile.name,
        file_size: selectedFile.size,
        storage_path: storagePath,
        encrypted_aes_key: encrypted.encryptedAesKey,
        iv: encrypted.iv,
      });

      if (dbError) throw dbError;

      setProgress("");
      setDone(true);
    } catch (err: any) {
      setError(err.message || "업로드 중 오류가 발생했습니다.");
    }

    setUploading(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) setSelectedFile(file);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#f5f6f5]">
        <p className="text-gray-500">로딩 중...</p>
      </div>
    );
  }

  if (done) {
    return (
      <div className="min-h-screen bg-[#f5f6f5] flex items-center justify-center p-4">
        <div className="bg-white shadow-sm border border-gray-200 p-8 w-full max-w-md text-center">
          <h2 className="text-xl font-bold text-[#2d3e50] mb-2">
            암호화 업로드 완료
          </h2>
          <p className="text-sm text-gray-500 mb-2">{selectedFile?.name}</p>
          <p className="text-xs text-gray-400 mb-6">
            파일이 AES-256-GCM으로 암호화되어 저장되었습니다. 복호화하려면{" "}
            {team?.threshold}명 이상의 팀원 승인이 필요합니다.
          </p>
          <Link
            href={`/team/${teamId}`}
            className="inline-block bg-[#7a9e87] text-white px-6 py-2.5 text-sm font-medium hover:bg-[#5c7a67] transition-colors"
          >
            파일 목록으로
          </Link>
        </div>
      </div>
    );
  }

  const keyReadyCount = members.filter((m) => m.has_key_share).length;
  const allKeysReady = team ? keyReadyCount >= team.total_members : false;

  return (
    <div className="min-h-screen bg-[#f5f6f5] p-4">
      <div className="max-w-lg mx-auto">
        <div className="flex items-center gap-3 mb-6 pt-4">
          <Link
            href={`/team/${teamId}`}
            className="text-gray-500 hover:text-gray-700 text-sm"
          >
            ← 돌아가기
          </Link>
        </div>

        <div className="bg-white shadow-sm border border-gray-200 p-6">
          <h1 className="text-xl font-bold text-[#2d3e50] mb-1">
            파일 암호화 업로드
          </h1>
          <p className="text-sm text-gray-500 mb-5">{team?.name}</p>

          {!allKeysReady && (
            <div className="bg-red-50 border border-red-200 p-4 mb-4">
              <p className="text-sm text-red-700">
                모든 팀원이 키를 등록해야 업로드할 수 있습니다. ({keyReadyCount}
                /{team?.total_members}명 완료)
              </p>
            </div>
          )}

          {/* 파일 드롭존 */}
          <div
            className={`border-2 border-dashed p-8 text-center cursor-pointer transition-colors mb-4 ${
              selectedFile
                ? "border-[#7a9e87] bg-[#e8f0ea]"
                : "border-gray-300 hover:border-[#7a9e87] hover:bg-gray-50"
            }`}
            onDrop={handleDrop}
            onDragOver={(e) => e.preventDefault()}
            onClick={() => fileInputRef.current?.click()}
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
            />
            {selectedFile ? (
              <div>
                <p className="text-2xl mb-2">📄</p>
                <p className="font-medium text-[#2d3e50] text-sm">
                  {selectedFile.name}
                </p>
                <p className="text-xs text-gray-500 mt-1">
                  {(selectedFile.size / 1024).toFixed(1)} KB
                </p>
                <p className="text-xs text-[#7a9e87] mt-2">클릭하여 변경</p>
              </div>
            ) : (
              <div>
                <p className="text-sm text-gray-600">
                  파일을 드래그하거나 클릭하여 선택
                </p>
                <p className="text-xs text-gray-400 mt-1">
                  영어 이름의 파일 지원 (파일형식은 상관 X)
                </p>
              </div>
            )}
          </div>

          {/* 암호화 정보 */}
          {allKeysReady && (
            <div className="bg-gray-50 p-3 mb-4 text-xs text-gray-500 space-y-1">
              <p>
                <strong>암호화:</strong> AES-256-GCM (파일 본문)
              </p>
              <p>
                <strong>키 보호:</strong> ElGamal (AES 키를 공통 공개키로
                암호화)
              </p>
              <p>
                <strong>복호화 조건:</strong> {team?.threshold}-of-
                {team?.total_members} 서명
              </p>
            </div>
          )}

          {progress && (
            <div className="bg-blue-50 border border-blue-200 px-3 py-2 text-sm text-blue-600 mb-4">
              {progress}
            </div>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-600 mb-4">
              {error}
            </div>
          )}

          <button
            onClick={handleUpload}
            disabled={uploading || !selectedFile || !allKeysReady}
            className="w-full bg-[#7a9e87] hover:bg-[#5c7a67] disabled:bg-gray-300 text-white font-medium py-2.5 transition-colors text-sm"
          >
            {uploading ? "업로드 중" : "암호화하여 업로드"}
          </button>
        </div>
      </div>
    </div>
  );
}
