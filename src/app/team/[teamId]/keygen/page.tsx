"use client";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import {
  generateLocalKeyShare,
  combinePublicKeyShares,
} from "@/lib/crypto/bridge";
import { Team, TeamMember } from "@/types";

type Step = "info" | "generate" | "exchange" | "done";

export default function KeyGenPage() {
  const router = useRouter();
  const params = useParams();
  const teamId = params.teamId as string;

  const [step, setStep] = useState<Step>("info");
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState("");
  const [team, setTeam] = useState<Team | null>(null);
  const [myMember, setMyMember] = useState<TeamMember | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);

  const [myPrivateKey, setMyPrivateKey] = useState("");
  const [myPublicKey, setMyPublicKey] = useState("");
  const [savedKey, setSavedKey] = useState(false);
  const [combining, setCombining] = useState(false);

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

    const mine = memberData?.find((m) => m.user_id === session.user.id);
    setMyMember(mine || null);

    setLoading(false);
  };

  const handleGenerate = () => {
    if (!team || !myMember) return;
    const share = generateLocalKeyShare(
      myMember.member_index,
      team.total_members,
    );
    setMyPrivateKey(share.privateKeyShare);
    setMyPublicKey(share.publicKeyShare);
    setStep("generate");
  };

  const handleUploadPublicKey = async () => {
    if (!myMember) return;
    setCombining(true);

    await supabase
      .from("team_members")
      .update({
        public_key_share: myPublicKey,
        has_key_share: true,
      })
      .eq("id", myMember.id);

    const { data: allMembers } = await supabase
      .from("team_members")
      .select("member_index, public_key_share, has_key_share")
      .eq("team_id", teamId)
      .order("member_index");

    const readyMembers =
      allMembers?.filter((m) => m.has_key_share && m.public_key_share) || [];

    if (team && readyMembers.length >= team.total_members) {
      const shares = readyMembers.map((m) => m.public_key_share!);
      const combined = combinePublicKeyShares(shares);
      console.log("Combined public key:", combined);
    }

    setCombining(false);
    setStep("done");
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#f5f6f5]">
        <p className="text-gray-500">로딩 중...</p>
      </div>
    );
  }

  const stepList: Step[] = ["info", "generate", "exchange", "done"];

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
          <h1 className="text-xl font-bold text-[#2d3e50] mb-1">DKG 키 생성</h1>
          <p className="text-sm text-gray-500 mb-5">
            {team?.name} — 멤버 {myMember?.member_index}번
          </p>

          {/* 스텝 인디케이터 */}
          <div className="flex items-center gap-2 mb-6">
            {stepList.map((s, i) => (
              <div key={s} className="flex items-center gap-2">
                <div
                  className={`w-6 h-6 flex items-center justify-center text-xs font-medium ${
                    step === s
                      ? "bg-[#7a9e87] text-white"
                      : stepList.indexOf(step) > i
                        ? "bg-green-500 text-white"
                        : "bg-gray-200 text-gray-500"
                  }`}
                >
                  {stepList.indexOf(step) > i ? "✓" : i + 1}
                </div>
                {i < 3 && <div className="w-8 h-0.5 bg-gray-200" />}
              </div>
            ))}
          </div>

          {/* Step 1: 안내 */}
          {step === "info" && (
            <div className="space-y-4">
              <div className="bg-[#e8f0ea] p-4">
                <h3 className="font-medium text-[#2d3e50] text-sm mb-2">
                  시작 전 주의사항
                </h3>
                <ul className="space-y-1.5 text-sm text-[#5c7a67]">
                  <li>
                    • 개인키 조각은{" "}
                    <strong>절대 서버에 전송되지 않습니다</strong>
                  </li>
                  <li>
                    • 생성된 개인키는 브라우저{" "}
                    <code className="bg-white px-1">localStorage</code>에
                    저장됩니다
                  </li>
                  <li>• 같은 브라우저에서만 복호화 참여가 가능합니다</li>
                  <li>
                    • 개인키를 분실하면 팀 파일 복호화가 불가능해질 수 있습니다
                  </li>
                </ul>
              </div>

              <div className="text-sm text-gray-600 space-y-1">
                <p>
                  <strong>팀 구조:</strong> {team?.threshold}-of-
                  {team?.total_members}
                </p>
                <p>
                  <strong>내 역할:</strong> 멤버 {myMember?.member_index}번
                </p>
                <p>
                  <strong>키 등록 현황:</strong>{" "}
                  {members.filter((m) => m.has_key_share).length}/
                  {team?.total_members}명 완료
                </p>
              </div>

              <button
                onClick={handleGenerate}
                className="w-full bg-[#7a9e87] hover:bg-[#5c7a67] text-white font-medium py-2.5 transition-colors text-sm"
              >
                키 생성 시작
              </button>
            </div>
          )}

          {/* Step 2: 키 생성 완료 */}
          {step === "generate" && (
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-sm font-medium text-gray-700">
                    개인키 조각 (비공개)
                  </label>
                  <span className="text-xs text-red-500">
                    서버 미전송 · 본인만 보관
                  </span>
                </div>
                <div className="bg-red-50 border border-red-200 p-3 font-mono text-xs text-red-800 break-all">
                  {myPrivateKey}
                </div>
                <p className="text-xs text-gray-400 mt-1">
                  이 값은 브라우저 localStorage에 자동 저장됩니다. 직접 백업해
                  두는 것을 권장합니다.
                </p>
              </div>

              <div>
                <label className="text-sm font-medium text-gray-700 block mb-1">
                  공개키 조각 (서버 공유)
                </label>
                <div className="bg-gray-50 border border-gray-200 p-3 font-mono text-xs text-gray-600 break-all">
                  {myPublicKey}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="saved"
                  checked={savedKey}
                  onChange={(e) => setSavedKey(e.target.checked)}
                  className="accent-[#7a9e87]"
                />
                <label htmlFor="saved" className="text-sm text-gray-700">
                  개인키를 안전하게 백업했습니다
                </label>
              </div>

              <button
                onClick={() => {
                  localStorage.setItem(`key_${teamId}_${userId}`, myPrivateKey);
                  setStep("exchange");
                }}
                disabled={!savedKey}
                className="w-full bg-[#7a9e87] hover:bg-[#5c7a67] disabled:bg-gray-300 text-white font-medium py-2.5 transition-colors text-sm"
              >
                다음 단계 (공개키 등록)
              </button>
            </div>
          )}

          {/* Step 3: 공개키 교환 */}
          {step === "exchange" && (
            <div className="space-y-4">
              <div className="bg-blue-50 border border-blue-200 p-4">
                <p className="text-sm text-blue-800">
                  공개키 조각을 서버에 등록합니다. 모든 팀원이 등록을 완료하면
                  공통 공개키가 생성됩니다.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-medium text-gray-700">
                  현재 등록 현황
                </p>
                {members.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between text-sm"
                  >
                    <span className="text-gray-600">
                      멤버 {member.member_index}번
                      {member.user_id === userId && " (나)"}
                    </span>
                    <span
                      className={
                        member.has_key_share
                          ? "text-green-600"
                          : "text-gray-400"
                      }
                    >
                      {member.has_key_share ? "✓ 등록됨" : "대기 중"}
                    </span>
                  </div>
                ))}
              </div>

              <button
                onClick={handleUploadPublicKey}
                disabled={combining}
                className="w-full bg-[#7a9e87] hover:bg-[#5c7a67] disabled:bg-gray-300 text-white font-medium py-2.5 transition-colors text-sm"
              >
                {combining ? "등록 중..." : "공개키 조각 등록하기"}
              </button>
            </div>
          )}

          {/* Step 4: 완료 */}
          {step === "done" && (
            <div className="text-center space-y-4">
              <h3 className="font-semibold text-[#2d3e50]">키 생성 완료</h3>
              <p className="text-sm text-gray-500">
                공개키 조각이 서버에 등록되었습니다. 모든 팀원이 등록을 완료하면
                파일 업로드 및 복호화가 가능합니다.
              </p>
              <Link
                href={`/team/${teamId}`}
                className="inline-block bg-[#7a9e87] text-white px-6 py-2.5 text-sm font-medium hover:bg-[#5c7a67] transition-colors"
              >
                팀 페이지로 돌아가기
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
