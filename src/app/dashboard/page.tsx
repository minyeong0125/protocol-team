"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { Team, DecryptRequest, FileRecord } from "@/types";

export default function DashboardPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [userName, setUserName] = useState("");
  const [userId, setUserId] = useState("");
  const [teams, setTeams] = useState<Team[]>([]);
  const [pendingRequests, setPendingRequests] = useState<DecryptRequest[]>([]);

  useEffect(() => {
    init();
  }, []);

  const init = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      router.push("/login");
      return;
    }

    const uid = session.user.id;
    setUserId(uid);

    const { data: profile } = await supabase
      .from("profiles")
      .select("name, email")
      .eq("id", uid)
      .single();
    setUserName(profile?.name || profile?.email || "");

    const { data: memberRows } = await supabase
      .from("team_members")
      .select("team_id")
      .eq("user_id", uid);

    if (memberRows && memberRows.length > 0) {
      const teamIds = memberRows.map((r) => r.team_id);
      const { data: teamData } = await supabase
        .from("teams")
        .select("*")
        .in("id", teamIds);
      setTeams(teamData || []);

      const { data: requests } = await supabase
        .from("decrypt_requests")
        .select("*, files(file_name), profiles(name,email)")
        .in("team_id", teamIds)
        .eq("status", "pending")
        .neq("requested_by", uid);
      setPendingRequests(requests || []);
    }

    setLoading(false);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push("/login");
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#f5f6f5]">
        <p className="text-gray-500">로딩 중...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f6f5]">
      {/* 상단 네비 */}
      <header className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-[#7a9e87] flex items-center justify-center">
              <span className="text-white text-xs font-bold">SV</span>
            </div>
            <span className="font-semibold text-[#2d3e50]">문턱암호 금고</span>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-sm text-gray-600">{userName}</span>
            <button
              onClick={handleLogout}
              className="text-sm text-gray-500 hover:text-gray-700"
            >
              로그아웃
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-6 space-y-6">
        {/* 승인 대기 알림 */}
        {pendingRequests.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 p-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="font-medium text-amber-800 text-sm">
                승인 대기 중인 복호화 요청 {pendingRequests.length}건
              </span>
            </div>
            <div className="space-y-2">
              {pendingRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between bg-white px-3 py-2"
                >
                  <div>
                    <span className="text-sm font-medium text-gray-800">
                      {(req as any).files?.file_name || "파일"}
                    </span>
                    <span className="text-xs text-gray-500 ml-2">
                      요청자:{" "}
                      {(req as any).profiles?.name ||
                        (req as any).profiles?.email}
                    </span>
                  </div>
                  <Link
                    href={`/decrypt/${req.id}`}
                    className="text-xs bg-amber-500 text-white px-3 py-1.5 hover:bg-amber-600 transition-colors"
                  >
                    승인하기
                  </Link>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 팀 목록 */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-[#2d3e50]">내 팀</h2>
            <Link
              href="/team"
              className="text-sm bg-[#7a9e87] text-white px-4 py-1.5 hover:bg-[#5c7a67] transition-colors"
            >
              + 팀 만들기 / 참여
            </Link>
          </div>

          {teams.length === 0 ? (
            <div className="bg-white border border-gray-200 p-8 text-center">
              <p className="text-gray-400 text-sm mb-4">
                아직 속한 팀이 없습니다
              </p>
              <Link
                href="/team"
                className="inline-block text-sm bg-[#7a9e87] text-white px-5 py-2 hover:bg-[#5c7a67] transition-colors"
              >
                팀 만들기 / 참여하기
              </Link>
            </div>
          ) : (
            <div className="grid gap-3">
              {teams.map((team) => (
                <TeamCard key={team.id} team={team} userId={userId} />
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function TeamCard({ team, userId }: { team: Team; userId: string }) {
  const [memberCount, setMemberCount] = useState<number>(0);
  const [hasKey, setHasKey] = useState<boolean>(false);

  useEffect(() => {
    supabase
      .from("team_members")
      .select("user_id, has_key_share")
      .eq("team_id", team.id)
      .then(({ data }) => {
        setMemberCount(data?.length || 0);
        const mine = data?.find((m) => m.user_id === userId);
        setHasKey(mine?.has_key_share || false);
      });
  }, [team.id, userId]);

  return (
    <div className="bg-white border border-gray-200 p-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-[#2d3e50]">{team.name}</h3>
            {!hasKey && (
              <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5">
                키 설정 필요
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 mt-1">
            <span className="text-xs text-gray-500">
              초대코드:{" "}
              <code className="bg-gray-100 px-1.5 py-0.5 font-mono">
                {team.invite_code}
              </code>
            </span>
            <span className="text-xs text-gray-500">
              {memberCount}/{team.total_members}명 · {team.threshold}-of-
              {team.total_members}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!hasKey && (
            <Link
              href={`/team/${team.id}/keygen`}
              className="text-xs border border-[#7a9e87] text-[#7a9e87] px-3 py-1.5 hover:bg-[#e8f0ea] transition-colors"
            >
              키 생성
            </Link>
          )}
          <Link
            href={`/team/${team.id}`}
            className="text-xs bg-[#7a9e87] text-white px-3 py-1.5 hover:bg-[#5c7a67] transition-colors"
          >
            파일 보기
          </Link>
        </div>
      </div>
    </div>
  );
}
