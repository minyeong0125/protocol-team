"use client";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { Team, TeamMember, FileRecord } from "@/types";

export default function TeamDetailPage() {
  const router = useRouter();
  const params = useParams();
  const teamId = params.teamId as string;

  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState("");
  const [team, setTeam] = useState<Team | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [myMember, setMyMember] = useState<TeamMember | null>(null);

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

    const mine = memberData?.find((m) => m.user_id === session.user.id) || null;
    setMyMember(mine);

    const { data: fileData } = await supabase
      .from("files")
      .select("*, profiles(name, email)")
      .eq("team_id", teamId)
      .order("created_at", { ascending: false });
    setFiles(fileData || []);

    setLoading(false);
  };

  const handleRequestDecrypt = async (fileId: string) => {
    const { data: requestData, error } = await supabase
      .from("decrypt_requests")
      .insert({
        file_id: fileId,
        team_id: teamId,
        requested_by: userId,
        status: "pending",
      })
      .select()
      .single();

    if (error || !requestData) {
      alert("요청 생성 실패: " + error?.message);
      return;
    }

    const { data: fileData } = await supabase
      .from("files")
      .select("encrypted_aes_key")
      .eq("id", fileId)
      .single();

    const privateKeyShare = localStorage.getItem(`key_${teamId}_${userId}`);

    if (fileData && privateKeyShare && myMember) {
      const { computePartialDecryption } = await import("@/lib/crypto/bridge");
      const partial = computePartialDecryption(fileData.encrypted_aes_key, {
        memberIndex: myMember.member_index,
        privateKeyShare,
        publicKeyShare: "",
      });

      await supabase.from("decrypt_approvals").insert({
        request_id: requestData.id,
        user_id: userId,
        partial_decryption: partial.partialResult,
      });
    }

    alert("복호화 요청을 보냈습니다. 팀원의 승인을 기다려주세요.");
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#f5f6f5]">
        <p className="text-gray-500">로딩 중...</p>
      </div>
    );
  }

  if (!team) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#f5f6f5]">
        <p className="text-gray-500">팀을 찾을 수 없습니다</p>
      </div>
    );
  }

  const keyReady = members.filter((m) => m.has_key_share).length;
  const allKeysReady = keyReady >= team.total_members;

  return (
    <div className="min-h-screen bg-[#f5f6f5]">
      <header className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="text-gray-500 hover:text-gray-700 text-sm"
            >
              ← 대시보드
            </Link>
            <span className="text-gray-300">/</span>
            <span className="font-semibold text-[#2d3e50]">{team.name}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs bg-[#e8f0ea] text-[#5c7a67] px-2 py-1">
              {team.threshold}-of-{team.total_members}
            </span>
            <span className="text-xs text-gray-500 font-mono bg-gray-100 px-2 py-1">
              {team.invite_code}
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-6 space-y-5">
        {!allKeysReady && (
          <div className="bg-white border border-[#7a9e87] p-4">
            <p className="text-sm text-black font-medium">
              일부 팀원이 아직 키 조각을 생성하지 않았습니다 ({keyReady}/
              {team.total_members}명 완료)
            </p>
            <p className="text-xs text-black mt-1">
              모든 멤버가 키 생성을 완료해야 파일 암호화/복호화가 가능합니다.
            </p>
            {myMember && !myMember.has_key_share && (
              <Link
                href={`/team/${teamId}/keygen`}
                className="inline-block mt-2 text-xs bg-[#7a9e87] text-white px-3 py-1.5 hover:bg-[#5c7a67] transition-colors"
              >
                내 키 생성하기
              </Link>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="bg-white border border-gray-200 p-4">
            <h2 className="font-semibold text-[#2d3e50] mb-3 text-sm">
              팀원 ({members.length}/{team.total_members})
            </h2>
            <div className="space-y-2">
              {members.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center justify-between"
                >
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 bg-[#e8f0ea] flex items-center justify-center text-xs text-[#5c7a67] font-medium">
                      {member.member_index}
                    </div>
                    <span className="text-sm text-gray-700">
                      {(member as any).profiles?.name ||
                        (member as any).profiles?.email}
                      {member.user_id === userId && (
                        <span className="text-xs text-gray-400 ml-1">(나)</span>
                      )}
                    </span>
                  </div>
                  <span
                    className={`text-xs px-1.5 py-0.5 ${
                      member.has_key_share
                        ? "bg-green-100 text-green-700"
                        : "bg-gray-100 text-gray-500"
                    }`}
                  >
                    {member.has_key_share ? "키 ✓" : "키 ✗"}
                  </span>
                </div>
              ))}
              {Array.from({ length: team.total_members - members.length }).map(
                (_, i) => (
                  <div key={`empty-${i}`} className="flex items-center gap-2">
                    <div className="w-6 h-6 bg-gray-100 flex items-center justify-center text-xs text-gray-400">
                      {members.length + i + 1}
                    </div>
                    <span className="text-sm text-gray-300">대기 중...</span>
                  </div>
                ),
              )}
            </div>
          </div>

          <div className="md:col-span-2 bg-white border border-gray-200 p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-[#2d3e50] text-sm">
                파일 ({files.length}개)
              </h2>
              {allKeysReady && (
                <Link
                  href={`/upload/${teamId}`}
                  className="text-xs bg-[#7a9e87] text-white px-3 py-1.5 hover:bg-[#5c7a67] transition-colors"
                >
                  + 파일 업로드
                </Link>
              )}
            </div>

            {files.length === 0 ? (
              <div className="text-center py-8 text-gray-400 text-sm">
                <p>업로드된 파일이 없습니다</p>
              </div>
            ) : (
              <div className="space-y-2">
                {files.map((file) => (
                  <div
                    key={file.id}
                    className="flex items-center justify-between p-3 bg-gray-50"
                  >
                    <div>
                      <p className="text-sm font-medium text-gray-800">
                        {file.file_name}
                      </p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {(file as any).profiles?.name ||
                          (file as any).profiles?.email}{" "}
                        ·{" "}
                        {new Date(file.created_at).toLocaleDateString("ko-KR")}
                        {file.file_size &&
                          ` · ${(file.file_size / 1024).toFixed(1)}KB`}
                      </p>
                    </div>
                    <button
                      onClick={() => handleRequestDecrypt(file.id)}
                      className="text-xs border border-[#7a9e87] text-[#7a9e87] px-3 py-1.5 hover:bg-[#e8f0ea] transition-colors"
                    >
                      복호화 요청
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
