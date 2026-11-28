import React, {useCallback, useEffect, useState} from "react";
import {Alert, Button, Card, Divider, Popconfirm, QRCode, Space, Spin, Tag, Typography} from "antd";
import {
    DeleteOutlined,
    DownloadOutlined,
    KeyOutlined,
    LaptopOutlined,
    LinkOutlined,
    MobileOutlined,
    ReloadOutlined,
} from "@ant-design/icons";
import {useTranslation} from "react-i18next";
import {
    AirDownload,
    AirEnrollment,
    AirState,
    AirViewerSession,
    closeViewerSession,
    createEnrollmentCode,
    createViewerSession,
    fetchAirState,
    fetchDownloadInfo,
    fetchViewerSession,
    revokeAirDevice,
} from "./airPhantomApi";

const onlineWindowMs = 45_000;

function isOnline(lastSeen: string | null | undefined): boolean {
    if (!lastSeen) return false;
    const ts = Date.parse(lastSeen);
    return Number.isFinite(ts) && Date.now() - ts < onlineWindowMs;
}

function formatTime(value: string | null | undefined): string {
    if (!value) return "-";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString();
}

export function PhantomService(): React.ReactElement {
    const {t} = useTranslation();
    const [state, setState] = useState<AirState | null>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const [enrollment, setEnrollment] = useState<AirEnrollment | null>(null);
    const [download, setDownload] = useState<AirDownload | null>(null);
    const [session, setSession] = useState<AirViewerSession | null>(null);
    const [sessionStatus, setSessionStatus] = useState("pending");
    const [devHost, setDevHost] = useState("");

    useEffect(() => {
        if (typeof window !== "undefined" && window.location.protocol === "http:") {
            setDevHost(window.location.hostname);
        }
    }, []);

    const load = useCallback(async (silent = false) => {
        if (!silent) setLoading(true);
        try {
            const next = await fetchAirState();
            setState(next);
            setError("");
        } catch (e: any) {
            setError(e?.message || t("phantomError"));
        } finally {
            if (!silent) setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        void load();
        const timer = setInterval(() => void load(true), 10_000);
        return () => clearInterval(timer);
    }, [load]);

    useEffect(() => {
        if (!session?.session_id) return;
        let cancelled = false;
        const tick = async () => {
            try {
                const status = await fetchViewerSession(session.session_id);
                if (!cancelled) setSessionStatus(status.status);
            } catch {
                // transient errors are ignored; the polling repeats
            }
        };
        void tick();
        const timer = setInterval(tick, 3_000);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [session?.session_id]);

    const activeDevices = (state?.devices || []).filter(device => device.status === "active");
    const primaryDevice = activeDevices.length ? activeDevices[0] : null;
    const webEnabled = !primaryDevice || primaryDevice.output_mode !== "overlay";

    const handleDownload = async () => {
        setBusy("download");
        setError("");
        try {
            const info = await fetchDownloadInfo();
            setDownload(info);
            const opened = window.open(info.url, "_blank", "noopener,noreferrer");
            if (!opened) {
                setError(t("phantomPopupBlocked"));
            }
        } catch (e: any) {
            setError(e?.message || t("phantomError"));
        } finally {
            setBusy("");
        }
    };

    const handleEnrollment = async () => {
        setBusy("enrollment");
        setError("");
        try {
            setEnrollment(await createEnrollmentCode());
        } catch (e: any) {
            setError(e?.message || t("phantomError"));
        } finally {
            setBusy("");
        }
    };

    const downloadDevCmd = () => {
        if (!enrollment || !devHost) return;
        const lines = [
            "@echo off",
            "chcp 65001 >nul",
            "set AIR_GRPC_INSECURE=1",
            "set EXE=",
            "for %%f in (\"%~dp0air_phantom-windows-amd64*.exe\") do set \"EXE=%%~ff\"",
            "if not defined EXE (",
            "  echo air_phantom-windows-amd64.exe not found next to this .cmd",
            "  pause",
            "  exit /b 1",
            ")",
            `"%EXE%" --api http://${devHost}:18080 --grpc ${devHost}:50051 --enroll ${enrollment.code}`,
            "pause",
        ];
        const blob = new Blob([lines.join("\r\n")], {type: "text/plain;charset=utf-8"});
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "air_phantom_dev.cmd";
        link.click();
        URL.revokeObjectURL(url);
    };

    const handleOpenViewer = async () => {
        if (!primaryDevice) return;
        setBusy("viewer");
        setError("");
        try {
            const created = await createViewerSession(primaryDevice.id);
            setSession(created);
            setSessionStatus("pending");
            window.open(created.qr_url, "_blank", "noopener,noreferrer");
        } catch (e: any) {
            setError(e?.message || t("phantomError"));
        } finally {
            setBusy("");
        }
    };

    const handleCloseViewer = async () => {
        if (!session) return;
        setBusy("close");
        try {
            await closeViewerSession(session.session_id);
        } catch {
            // session may already be expired
        } finally {
            setSession(null);
            setSessionStatus("pending");
            setBusy("");
        }
    };

    const handleRevoke = async (deviceId: string) => {
        setBusy(`revoke:${deviceId}`);
        setError("");
        try {
            await revokeAirDevice(deviceId);
            if (session) {
                setSession(null);
                setSessionStatus("pending");
            }
            await load(true);
        } catch (e: any) {
            setError(e?.message || t("phantomError"));
        } finally {
            setBusy("");
        }
    };

    const viewerStatusLabel = sessionStatus === "active"
        ? t("phantomViewerConnected")
        : sessionStatus === "closed" || sessionStatus === "expired"
            ? t("phantomViewerClosed")
            : t("phantomViewerWaiting");

    return (
        <Card title={<span><LaptopOutlined/> {t("phantomService")}</span>}>
            <Typography.Paragraph type="secondary">
                {t("phantomServiceDescription")}
            </Typography.Paragraph>

            {error && <Alert type="error" showIcon message={error} style={{marginBottom: 16}}/>}

            <Spin spinning={loading}>
                <Space wrap>
                    <Button type="primary" icon={<DownloadOutlined/>} loading={busy === "download"}
                            onClick={handleDownload}>
                        {t("phantomDownload")}
                    </Button>
                    <Button icon={<KeyOutlined/>} loading={busy === "enrollment"} onClick={handleEnrollment}>
                        {t("phantomGetCode")}
                    </Button>
                    <Button icon={<ReloadOutlined/>} onClick={() => void load()}>
                        {t("phantomRefresh")}
                    </Button>
                </Space>

                {download && (
                    <Typography.Paragraph type="secondary" style={{marginTop: 12}}>
                        {t("phantomDownloadVersion")}: {download.version || "latest"} · {download.platform}/{download.arch}
                        {" "}
                        <Typography.Link href={download.url} target="_blank" rel="noopener noreferrer">
                            {t("phantomDownloadLink")}
                        </Typography.Link>
                    </Typography.Paragraph>
                )}

                {enrollment && (
                    <Card size="small" style={{marginTop: 16, background: "rgba(22, 119, 255, 0.04)"}}>
                        <Typography.Text type="secondary">{t("phantomCode")}</Typography.Text>
                        <Typography.Title level={2} copyable style={{margin: "4px 0"}}>
                            {enrollment.code}
                        </Typography.Title>
                        <Typography.Text type="secondary">
                            {t("phantomCodeExpires")}: {formatTime(enrollment.expires_at)}
                        </Typography.Text>
                        <Typography.Paragraph type="secondary" style={{marginTop: 8, marginBottom: 0}}>
                            {t("phantomEnrollmentHint")}
                        </Typography.Paragraph>
                        {devHost && (
                            <div style={{marginTop: 12}}>
                                <Alert
                                    type="warning"
                                    showIcon
                                    message={t("phantomDevWarning")}
                                    style={{marginBottom: 8}}
                                />
                                <Typography.Text type="secondary">
                                    {t("phantomDevCommandHint")}
                                </Typography.Text>
                                <Typography.Paragraph style={{marginTop: 4, marginBottom: 8}}>
                                    <Typography.Text code copyable>
                                        {`$env:AIR_GRPC_INSECURE="1"; .\\air_phantom-windows-amd64.exe --api http://${devHost}:18080 --grpc ${devHost}:50051 --enroll ${enrollment.code}`}
                                    </Typography.Text>
                                </Typography.Paragraph>
                                <Button size="small" icon={<DownloadOutlined/>} onClick={downloadDevCmd}>
                                    {t("phantomDownloadDevCmd")}
                                </Button>
                                <Typography.Paragraph type="secondary" style={{marginTop: 6, marginBottom: 0}}>
                                    {t("phantomDevCmdHelp")}
                                </Typography.Paragraph>
                            </div>
                        )}
                    </Card>
                )}

                <Divider/>

                <Typography.Title level={5}>{t("phantomDevice")}</Typography.Title>
                {!activeDevices.length && (
                    <Alert
                        type="info"
                        showIcon
                        message={t("phantomNoDevice")}
                        description={t("phantomEnrollmentHint")}
                    />
                )}
                {activeDevices.map(device => {
                    const online = isOnline(device.last_seen);
                    return (
                        <Card size="small" key={device.id} style={{marginBottom: 8}}>
                            <Space wrap>
                                <Typography.Text strong>{device.name || device.id}</Typography.Text>
                                <Tag color={online ? "green" : "default"}>
                                    {online ? t("phantomOnline") : t("phantomOffline")}
                                </Tag>
                                <Tag>{device.os}/{device.arch}</Tag>
                                <Tag>{t("phantomAgentVersion")}: {device.agent_version || "-"}</Tag>
                                <Tag>{t("phantomMode")}: {device.output_mode || "-"}</Tag>
                                {device.last_seen && (
                                    <Typography.Text type="secondary">
                                        {t("phantomLastSeen")}: {formatTime(device.last_seen)}
                                    </Typography.Text>
                                )}
                            </Space>
                            <div style={{marginTop: 8}}>
                                <Popconfirm
                                    title={t("phantomRevokeConfirm")}
                                    okText={t("Yes")}
                                    cancelText={t("cancel")}
                                    okButtonProps={{danger: true}}
                                    onConfirm={() => handleRevoke(device.id)}
                                >
                                    <Button danger size="small" icon={<DeleteOutlined/>}
                                            loading={busy === `revoke:${device.id}`}>
                                        {t("phantomRevoke")}
                                    </Button>
                                </Popconfirm>
                            </div>
                        </Card>
                    );
                })}

                <Divider/>

                <Typography.Title level={5}>{t("phantomViewerTitle")}</Typography.Title>
                {!session ? (
                    <Space direction="vertical">
                        <Typography.Text type="secondary">{t("phantomViewerHint")}</Typography.Text>
                        <Button type="primary" icon={<MobileOutlined/>} loading={busy === "viewer"}
                                disabled={!primaryDevice || !webEnabled} onClick={handleOpenViewer}>
                            {t("phantomOpenViewer")}
                        </Button>
                        {primaryDevice && !webEnabled && (
                            <Typography.Text type="secondary">{t("phantomViewerOverlayOnly")}</Typography.Text>
                        )}
                    </Space>
                ) : (
                    <Card size="small">
                        <Space align="start" wrap size="large">
                            <QRCode value={session.qr_url} size={200}/>
                            <Space direction="vertical">
                                <Typography.Text>{t("phantomViewerHint")}</Typography.Text>
                                <Typography.Text type="secondary">
                                    {t("phantomPairingCode")}:{" "}
                                    <Typography.Text copyable>{session.pairing_code}</Typography.Text>
                                </Typography.Text>
                                <Tag color={sessionStatus === "active" ? "green" : "blue"}>
                                    {viewerStatusLabel}
                                </Tag>
                                <Typography.Text type="secondary">
                                    {t("phantomCodeExpires")}: {formatTime(session.expires_at)}
                                </Typography.Text>
                                <Space wrap>
                                    <Button icon={<LinkOutlined/>} href={session.qr_url} target="_blank"
                                            rel="noopener noreferrer">
                                        {t("phantomOpenLink")}
                                    </Button>
                                    <Button loading={busy === "close"} onClick={handleCloseViewer}>
                                        {t("phantomCloseViewer")}
                                    </Button>
                                </Space>
                            </Space>
                        </Space>
                    </Card>
                )}
            </Spin>
        </Card>
    );
}
