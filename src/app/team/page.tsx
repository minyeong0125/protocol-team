"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

function generateInviteCode(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  return Array.from(
    { length: 6 },
    () => chars[Math.floor(Math.random() * chars.length)],
  ).join("");
}

export default function TeamPage() {
  const router = useRouter();
  const [tab, setTab] = useState<"create" | "join">("create");

  const [teamName, setTeamName] = useState("");
  const [totalMembers, setTotalMembers] = useState(2);
  const [threshold, setThreshold] = useState(2);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const [inviteCode, setInviteCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState("");

  const handleTotalMembersChange = (val: number) => {
    const n = Math.max(2, Math.min(10, val));
    setTotalMembers(n);
    if (threshold > n) setThreshold(n);
  };

  const handleThresholdChange = (val: number) => {
    const t = Math.max(2, Math.min(totalMembers, val));
    setThreshold(t);
  };

  const handleCreate = async () => {
    setCreating(true);
    setCreateError("");

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      router.push("/login");
      return;
    }

    const code = generateInviteCode();

    const { data: team, error: teamError } = await supabase
      .from("teams")
      .insert({
        name: teamName,
        invite_code: code,
        threshold,
        total_members: totalMembers,
        created_by: session.user.id,
      })
      .select()
      .single();

    if (teamError) {
      setCreateError(teamError.message);
      setCreating(false);
      return;
    }

    const { error: memberError } = await supabase.from("team_members").insert({
      team_id: team.id,
      user_id: session.user.id,
      member_index: 1,
    });

    if (memberError) {
      setCreateError(memberError.message);
      setCreating(false);
      return;
    }

    router.push(`/team/${team.id}`);
  };

  const handleJoin = async () => {
    setJoining(true);
    setJoinError("");

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      router.push("/login");
      return;
    }

    const code = inviteCode.trim().toUpperCase();

    const { data: team, error: teamError } = await supabase
      .from("teams")
      .select("*")
      .eq("invite_code", code)
      .single();

    if (teamError || !team) {
      setJoinError("유효하지 않은 초대 코드입니다.");
      setJoining(false);
      return;
    }

    const { data: existing } = await supabase
      .from("team_members")
      .select("id")
      .eq("team_id", team.id)
      .eq("user_id", session.user.id)
      .single();

    if (existing) {
      router.push(`/team/${team.id}`);
      return;
    }

    const { data: members } = await supabase
      .from("team_members")
      .select("member_index")
      .eq("team_id", team.id)
      .order("member_index", { ascending: false });

    if (members && members.length >= team.total_members) {
      setJoinError("팀 인원이 가득 찼습니다.");
      setJoining(false);
      return;
    }

    const nextIndex =
      members && members.length > 0 ? members[0].member_index + 1 : 1;

    const { error: insertError } = await supabase.from("team_members").insert({
      team_id: team.id,
      user_id: session.user.id,
      member_index: nextIndex,
    });

    if (insertError) {
      setJoinError(insertError.message);
      setJoining(false);
      return;
    }

    router.push(`/team/${team.id}`);
  };

  return (
    <div className="min-h-screen bg-[#f5f6f5] p-4">
      <div className="max-w-lg mx-auto">
        <div className="flex items-center gap-3 mb-6 pt-4">
          <Link
            href="/dashboard"
            className="text-gray-500 hover:text-gray-700 text-sm"
          >
            ← 돌아가기
          </Link>
        </div>

        <div className="bg-white shadow-sm border border-gray-200 p-6">
          <h1 className="text-xl font-bold text-[#2d3e50] mb-5">팀 설정</h1>

          {/* 탭 */}
          <div className="flex gap-1 bg-gray-100 p-1 mb-6">
            <button
              onClick={() => setTab("create")}
              className={`flex-1 py-2 text-sm font-medium transition-colors ${
                tab === "create"
                  ? "bg-white text-[#2d3e50] shadow-sm"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              팀 만들기
            </button>
            <button
              onClick={() => setTab("join")}
              className={`flex-1 py-2 text-sm font-medium transition-colors ${
                tab === "join"
                  ? "bg-white text-[#2d3e50] shadow-sm"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              팀 참여
            </button>
          </div>

          {/* 팀 만들기 */}
          {tab === "create" && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  팀 이름
                </label>
                <input
                  type="text"
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  className="w-full border border-gray-300 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7a9e87] focus:border-transparent"
                  placeholder="팀 이름을 입력하세요"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  전체 팀원 수 (n)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleTotalMembersChange(totalMembers - 1)}
                    className="w-9 h-9 border border-gray-300 text-gray-600 hover:bg-gray-50 text-lg font-medium transition-colors flex items-center justify-center"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={2}
                    max={10}
                    value={totalMembers}
                    onChange={(e) =>
                      handleTotalMembersChange(parseInt(e.target.value) || 2)
                    }
                    className="w-16 border border-gray-300 px-2 py-2 text-sm text-center font-bold text-[#7a9e87] focus:outline-none focus:ring-2 focus:ring-[#7a9e87] focus:border-transparent"
                  />
                  <button
                    onClick={() => handleTotalMembersChange(totalMembers + 1)}
                    className="w-9 h-9 border border-gray-300 text-gray-600 hover:bg-gray-50 text-lg font-medium transition-colors flex items-center justify-center"
                  >
                    +
                  </button>
                </div>
                <p className="text-xs text-gray-400 mt-1">
                  팀에 참여할 수 있는 최대 인원 수 (2–10)
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  복호화 임계값 t (문턱값)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleThresholdChange(threshold - 1)}
                    className="w-9 h-9 border border-gray-300 text-gray-600 hover:bg-gray-50 text-lg font-medium transition-colors flex items-center justify-center"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={2}
                    max={totalMembers}
                    value={threshold}
                    onChange={(e) =>
                      handleThresholdChange(parseInt(e.target.value) || 2)
                    }
                    className="w-16 border border-gray-300 px-2 py-2 text-sm text-center font-bold text-[#7a9e87] focus:outline-none focus:ring-2 focus:ring-[#7a9e87] focus:border-transparent"
                  />
                  <button
                    onClick={() => handleThresholdChange(threshold + 1)}
                    className="w-9 h-9 border border-gray-300 text-gray-600 hover:bg-gray-50 text-lg font-medium transition-colors flex items-center justify-center"
                  >
                    +
                  </button>
                </div>
                <p className="text-xs text-gray-400 mt-1">
                  파일 복호화 시 최소 {threshold}명의 승인이 필요합니다 (
                  {threshold}-of-{totalMembers})
                </p>
              </div>

              {/* 요약 */}
              <div className="bg-[#e8f0ea] px-4 py-3 text-sm text-[#5c7a67]">
                <strong>
                  {threshold}-of-{totalMembers}
                </strong>{" "}
                구조: 전체 {totalMembers}명 중 {threshold}명 이상이 동의해야
                파일 복호화 가능
              </div>

              {createError && (
                <div className="bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-600">
                  {createError}
                </div>
              )}

              <button
                onClick={handleCreate}
                disabled={creating || !teamName.trim()}
                className="w-full bg-[#7a9e87] hover:bg-[#5c7a67] disabled:bg-gray-300 text-white font-medium py-2.5 transition-colors text-sm"
              >
                {creating ? "생성 중..." : "팀 만들기"}
              </button>
            </div>
          )}

          {/* 팀 참여 */}
          {tab === "join" && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  초대 코드
                </label>
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  className="w-full border border-gray-300 px-3 py-2.5 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-[#7a9e87] focus:border-transparent"
                  placeholder="XXXXXX"
                  maxLength={6}
                />
                <p className="text-xs text-gray-400 mt-1">
                  6자리 초대 코드 입력
                </p>
              </div>

              {joinError && (
                <div className="bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-600">
                  {joinError}
                </div>
              )}

              <button
                onClick={handleJoin}
                disabled={joining || inviteCode.length !== 6}
                className="w-full bg-[#7a9e87] hover:bg-[#5c7a67] disabled:bg-gray-300 text-white font-medium py-2.5 transition-colors text-sm"
              >
                {joining ? "참여 중..." : "팀 참여하기"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
