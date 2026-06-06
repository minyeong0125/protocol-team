"use client";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { combinePartialDecryptions, decryptFile } from "@/lib/crypto/bridge";
import { DecryptRequest, DecryptApproval, FileRecord, Team } from "@/types";

export default function DecryptPage() {
  const router = useRouter();
  const params = useParams();
  const requestId = params.requestId as string;

  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState("");
  const [request, setRequest] = useState<DecryptRequest | null>(null);
  const [file, setFile] = useState<FileRecord | null>(null);
  const [team, setTeam] = useState<Team | null>(null);
  const [approvals, setApprovals] = useState<DecryptApproval[]>([]);
  const [myMemberIndex, setMyMemberIndex] = useState(0);

  const [approving, setApproving] = useState(false);
  const [alreadyApproved, setAlreadyApproved] = useState(false);
  const [decrypting, setDecrypting] = useState(false);
  const [decryptedUrl, setDecryptedUrl] = useState("");
  const [decryptedFileName, setDecryptedFileName] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (requestId) init();
  }, [requestId]);

  useEffect(() => {
    if (!requestId) return;
    const channel = supabase
      .channel(`approvals_${requestId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "decrypt_approvals",
          filter: `request_id=eq.${requestId}`,
        },
        () => {
          fetchApprovals();
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [requestId]);

  const init = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      router.push("/login");
      return;
    }
    setUserId(session.user.id);

    const { data: reqData } = await supabase
      .from("decrypt_requests")
      .select("*, profiles(name, email)")
      .eq("id", requestId)
      .single();
    setRequest(reqData);

    if (reqData) {
      const { data: fileData } = await supabase
        .from("files")
        .select("*")
        .eq("id", reqData.file_id)
        .single();
      setFile(fileData);

      const { data: teamData } = await supabase
        .from("teams")
        .select("*")
        .eq("id", reqData.team_id)
        .single();
      setTeam(teamData);

      const { data: memberData } = await supabase
        .from("team_members")
        .select("member_index")
        .eq("team_id", reqData.team_id)
        .eq("user_id", session.user.id)
        .single();
      setMyMemberIndex(memberData?.member_index || 0);
    }

    await fetchApprovals(session.user.id);
    setLoading(false);
  };

  const fetchApprovals = async (uid?: string) => {
    const { data } = await supabase
      .from("decrypt_approvals")
      .select("*")
      .eq("request_id", requestId);
    setApprovals(data || []);

    const checkId = uid || userId;
    if (checkId) {
      const mine = data?.find((a) => a.user_id === checkId);
      setAlreadyApproved(!!mine);
    }
  };

  const handleApprove = async () => {
    if (!file || !team) return;
    setApproving(true);
    setError("");

    const privateKeyShare = localStorage.getItem(
      `key_${file.team_id}_${userId}`,
    );
    if (!privateKeyShare) {
      setError("개인키 조각을 찾을 수 없습니다. 키 생성을 다시 해주세요.");
      setApproving(false);
      return;
    }

    const { computePartialDecryption } = await import("@/lib/crypto/bridge");
    const partial = computePartialDecryption(file.encrypted_aes_key, {
      memberIndex: myMemberIndex,
      privateKeyShare,
      publicKeyShare: "",
    });

    const { error: approveError } = await supabase
      .from("decrypt_approvals")
      .insert({
        request_id: requestId,
        user_id: userId,
        partial_decryption: partial.partialResult,
      });

    if (approveError) {
      setError(approveError.message);
    } else {
      setAlreadyApproved(true);
      await fetchApprovals();
    }
    setApproving(false);
  };

  const handleFinalDecrypt = async () => {
    if (!file || !team) return;
    setDecrypting(true);
    setError("");

    if (approvals.length < team.threshold) {
      setError(
        `아직 승인이 부족합니다. (${approvals.length}/${team.threshold})`,
      );
      setDecrypting(false);
      return;
    }

    const partials = approvals
      .filter((a) => a.partial_decryption)
      .map((a) => ({
        memberIndex: 0,
        partialResult: a.partial_decryption!,
      }));

    const aesKeyBytes = combinePartialDecryptions(
      partials,
      file.encrypted_aes_key,
      team.threshold,
    );
    if (!aesKeyBytes) {
      setError("복호화 실패: 부분 복호화 결합 오류");
      setDecrypting(false);
      return;
    }

    const { data: fileData, error: downloadError } = await supabase.storage
      .from("encrypted-files")
      .download(file.storage_path);

    if (downloadError || !fileData) {
      setError("파일 다운로드 실패: " + downloadError?.message);
      setDecrypting(false);
      return;
    }

    try {
      const encryptedBuffer = await fileData.arrayBuffer();
      const decryptedBuffer = await decryptFile(
        encryptedBuffer,
        file.iv,
        aesKeyBytes,
      );
      const blob = new Blob([decryptedBuffer]);
      const url = URL.createObjectURL(blob);
      setDecryptedUrl(url);
      setDecryptedFileName(file.file_name);

      await supabase
        .from("decrypt_requests")
        .update({ status: "completed" })
        .eq("id", requestId);
    } catch {
      setError("복호화 실패: 키가 올바르지 않습니다.");
    }

    setDecrypting(false);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#f5f6f5]">
        <p className="text-gray-500">로딩 중...</p>
      </div>
    );
  }

  const approvalCount = approvals.length;
  const threshold = team?.threshold || 2;
  const isRequester = request?.requested_by === userId;
  const canFinalDecrypt = approvalCount >= threshold && !decryptedUrl;

  return (
    <div className="min-h-screen bg-[#f5f6f5] p-4">
      <div className="max-w-lg mx-auto">
        <div className="flex items-center gap-3 mb-6 pt-4">
          <Link
            href="/dashboard"
            className="text-gray-500 hover:text-gray-700 text-sm"
          >
            ← 대시보드
          </Link>
        </div>

        <div className="bg-white shadow-sm border border-gray-200 p-6">
          <h1 className="text-xl font-bold text-[#2d3e50] mb-1">복호화 요청</h1>
          <p className="text-sm text-gray-500 mb-5">{team?.name}</p>

          <div className="bg-gray-50 p-4 mb-5">
            <div className="flex items-center gap-3">
              <div>
                <p className="font-medium text-[#2d3e50] text-sm">
                  {file?.file_name}
                </p>
                <p className="text-xs text-gray-500 mt-0.5">
                  요청자:{" "}
                  {(request as any)?.profiles?.name ||
                    (request as any)?.profiles?.email}
                  {" · "}
                  {new Date(request?.created_at || "").toLocaleDateString(
                    "ko-KR",
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="mb-5">
            <div className="flex items-center justify-between mb-2">
              <p className="text-sm font-medium text-gray-700">승인 현황</p>
              <span className="text-sm font-bold text-[#7a9e87]">
                {approvalCount} / {threshold}
              </span>
            </div>
            <div className="w-full bg-gray-200 h-2">
              <div
                className="bg-[#7a9e87] h-2 transition-all"
                style={{
                  width: `${Math.min((approvalCount / threshold) * 100, 100)}%`,
                }}
              />
            </div>
            <p className="text-xs text-gray-400 mt-1">
              {approvalCount >= threshold
                ? "임계값 달성 복호화 가능"
                : `${threshold - approvalCount}명의 추가 승인이 필요합니다`}
            </p>
          </div>

          {approvals.length > 0 && (
            <div className="bg-green-50 p-3 mb-5">
              <p className="text-xs font-medium text-green-700 mb-1.5">
                승인 완료:
              </p>
              {approvals.map((approval) => (
                <p key={approval.id} className="text-xs text-green-600">
                  ✓ {new Date(approval.approved_at).toLocaleTimeString("ko-KR")}
                </p>
              ))}
            </div>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-600 mb-4">
              {error}
            </div>
          )}

          {decryptedUrl && (
            <div className="bg-green-50 border border-green-200 p-4 mb-4 text-center">
              <p className="text-sm font-medium text-green-800 mb-3">
                복호화 성공
              </p>
              <a
                href={decryptedUrl}
                download={decryptedFileName}
                className="inline-block bg-green-600 text-white px-5 py-2.5 text-sm font-medium hover:bg-green-700 transition-colors"
              >
                {decryptedFileName} 다운로드
              </a>
            </div>
          )}

          <div className="space-y-2">
            {!isRequester &&
              !alreadyApproved &&
              request?.status === "pending" && (
                <button
                  onClick={handleApprove}
                  disabled={approving}
                  className="w-full bg-[#7a9e87] hover:bg-[#5c7a67] disabled:bg-gray-300 text-white font-medium py-2.5 transition-colors text-sm"
                >
                  {approving ? "부분 복호화 계산 중..." : "복호화 승인하기"}
                </button>
              )}

            {!isRequester && alreadyApproved && (
              <div className="bg-green-50 border border-green-200 px-3 py-2.5 text-sm text-green-700 text-center">
                이미 승인했습니다
              </div>
            )}

            {canFinalDecrypt && (
              <button
                onClick={handleFinalDecrypt}
                disabled={decrypting}
                className="w-full bg-[#7a9e87] hover:bg-[#5c7a67] disabled:bg-gray-300 text-white font-medium py-2.5 transition-colors text-sm"
              >
                {decrypting ? "복호화 중..." : "파일 복호화 및 다운로드"}
              </button>
            )}

            {approvalCount < threshold && isRequester && (
              <div className="bg-amber-50 border border-amber-200 px-3 py-2.5 text-sm text-amber-700 text-center">
                팀원의 승인을 기다리는 중... ({approvalCount}/{threshold})
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
