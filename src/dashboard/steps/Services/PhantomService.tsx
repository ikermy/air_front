import React, {useCallback, useEffect, useRef, useState} from "react";
import {Alert, Button, Card, Divider, Form, Input, Popconfirm, QRCode, Radio, Space, Spin, Switch, Tag, Typography} from "antd";
import {
    DeleteOutlined,
    DownloadOutlined,
    LaptopOutlined,
    LinkOutlined,
    PoweroffOutlined,
    RedoOutlined,
    ReloadOutlined,
} from "@ant-design/icons";
import {useTranslation} from "react-i18next";
import {
    AirDevice,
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
    saveAirDeviceConfig,
    sendAirDeviceCommand,
} from "./airPhantomApi";

const onlineWindowMs = 45_000;

const hotkeyFields = [
    {key: "toggle_mic", value: "ctrl+m", label: "phantomHotkeyToggleMic"},
    {key: "toggle_loopback", value: "ctrl+alt+a", label: "phantomHotkeyToggleLoopback"},
    {key: "screenshot", value: "ctrl+alt+s", label: "phantomHotkeyScreenshot"},
    {key: "send_screenshots", value: "ctrl+alt+enter", label: "phantomHotkeySendScreenshots"},
    {key: "clear_buffer", value: "ctrl+alt+c", label: "phantomHotkeyClearBuffer"},
    {key: "scroll_up", value: "ctrl+alt+up", label: "phantomHotkeyScrollUp"},
    {key: "scroll_down", value: "ctrl+alt+down", label: "phantomHotkeyScrollDown"},
    {key: "nav_prev", value: "ctrl+alt+left", label: "phantomHotkeyNavPrev"},
    {key: "nav_next", value: "ctrl+alt+right", label: "phantomHotkeyNavNext"},
    {key: "tab_prev", value: "ctrl+shift+,", label: "phantomHotkeyTabPrev"},
    {key: "tab_next", value: "ctrl+shift+.", label: "phantomHotkeyTabNext"},
    {key: "reset_context", value: "ctrl+alt+r", label: "phantomHotkeyResetContext"},
    {key: "send_selection", value: "ctrl+alt+q", label: "phantomHotkeySendSelection"},
] as const;

const defaultHotkeys: Record<string, string> = Object.fromEntries(
    hotkeyFields.map(field => [field.key, field.value]),
);

type SettingsForm = {
    output_mode: string;
    language: string;
    debug: boolean;
    hotkeys: Record<string, string>;
};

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
    const [form] = Form.useForm<SettingsForm>();
    const [state, setState] = useState<AirState | null>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const [enrollment, setEnrollment] = useState<AirEnrollment | null>(null);
    const [download, setDownload] = useState<AirDownload | null>(null);
    const [session, setSession] = useState<AirViewerSession | null>(null);
    const [sessionStatus, setSessionStatus] = useState("pending");
    const [settingsSaved, setSettingsSaved] = useState(false);
    const [commandSent, setCommandSent] = useState("");
    const [codeRetry, setCodeRetry] = useState(0);
    const loadedConfigRef = useRef("");
    const creatingSessionRef = useRef(false);
    const enrollingRef = useRef(false);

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

    const activeDevices = (state?.devices || []).filter(device => device.status === "active");
    const primaryDevice = activeDevices.length ? activeDevices[0] : null;
    const webEnabled = !!primaryDevice && primaryDevice.output_mode !== "overlay";
    const actualMode = primaryDevice?.output_mode || "both";

    const requestEnrollmentCode = useCallback(async () => {
        if (enrollingRef.current) return;
        enrollingRef.current = true;
        try {
            setEnrollment(await createEnrollmentCode());
            setError("");
        } catch (e: any) {
            setError(e?.message || t("phantomError"));
            setTimeout(() => setCodeRetry(value => value + 1), 5_000);
        } finally {
            enrollingRef.current = false;
        }
    }, [t]);

    useEffect(() => {
        if (!settingsSaved) return;
        const timer = setTimeout(() => setSettingsSaved(false), 8_000);
        return () => clearTimeout(timer);
    }, [settingsSaved]);

    useEffect(() => {
        if (!commandSent) return;
        const timer = setTimeout(() => setCommandSent(""), 8_000);
        return () => clearTimeout(timer);
    }, [commandSent]);

    // Код привязки показывается автоматически, пока нет активного устройства,
    // и обновляется после истечения TTL.
    useEffect(() => {
        if (loading) return;
        if (primaryDevice) {
            if (enrollment) setEnrollment(null);
            return;
        }
        if (!enrollment) {
            void requestEnrollmentCode();
            return;
        }
        const ms = Date.parse(enrollment.expires_at) - Date.now();
        if (!Number.isFinite(ms) || ms <= 0) {
            setEnrollment(null);
            return;
        }
        const timer = setTimeout(() => setEnrollment(null), ms + 500);
        return () => clearTimeout(timer);
    }, [loading, primaryDevice?.id, enrollment?.expires_at, codeRetry, requestEnrollmentCode]);

    useEffect(() => {
        const device = state?.device;
        if (!device) return;
        const config = device.config || {};
        const mode = config.output_mode || device.desired_output_mode || device.output_mode || "both";
        const key = `${device.id}:${device.config_version || 0}:${mode}`;
        if (loadedConfigRef.current === key) return;
        loadedConfigRef.current = key;
        form.setFieldsValue({
            output_mode: mode,
            language: config.language || "auto",
            debug: !!config.debug,
            hotkeys: {...defaultHotkeys, ...(config.hotkeys || {})},
        });
    }, [state?.device?.id, state?.device?.config_version, form]);

    // QR появляется автоматически, как только устройство в режиме web/both.
    useEffect(() => {
        if (!primaryDevice || !webEnabled) {
            if (session) {
                setSession(null);
                setSessionStatus("pending");
            }
            return;
        }
        if (session || creatingSessionRef.current) return;
        creatingSessionRef.current = true;
        createViewerSession(primaryDevice.id)
            .then(created => {
                setSession(created);
                setSessionStatus("pending");
            })
            .catch((e: any) => setError(e?.message || t("phantomError")))
            .finally(() => {
                creatingSessionRef.current = false;
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [primaryDevice?.id, webEnabled, session?.session_id]);

    useEffect(() => {
        if (!session?.session_id) return;
        let cancelled = false;
        const tick = async () => {
            try {
                const status = await fetchViewerSession(session.session_id);
                if (cancelled) return;
                setSessionStatus(status.status);
                if (status.status === "closed" || status.status === "expired") {
                    setTimeout(() => setSession(current => current?.session_id === session.session_id ? null : current), 2_000);
                }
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

    const handleSaveSettings = async () => {
        if (!primaryDevice) return;
        setSettingsSaved(false);
        try {
            const values = await form.validateFields();
            setBusy("settings");
            const language = values.language === "auto" ? "" : values.language;
            await saveAirDeviceConfig(
                primaryDevice.id,
                values.output_mode,
                values.hotkeys || {},
                language || "",
                !!values.debug,
            );
            setSettingsSaved(true);
            await load(true);
        } catch (e: any) {
            if (e?.errorFields) return; // validation errors are shown by the form
            setError(e?.message || t("phantomError"));
        } finally {
            setBusy("");
        }
    };

    const handleRefreshViewer = async () => {
        const current = session;
        setSession(null);
        setSessionStatus("pending");
        if (!current) return;
        setBusy("close");
        try {
            await closeViewerSession(current.session_id);
        } catch {
            // session may already be expired
        } finally {
            setBusy("");
        }
    };

    const handleCommand = async (device: AirDevice, command: "stop" | "restart") => {
        setBusy(`command:${device.id}:${command}`);
        setError("");
        setCommandSent("");
        try {
            await sendAirDeviceCommand(device.id, command);
            setCommandSent(
                command === "stop" ? t("phantomCommandStopSent") : t("phantomCommandRestartSent"),
            );
        } catch (e: any) {
            const message = String(e?.message || "");
            if (message.includes("offline")) {
                setError(t("phantomDeviceOffline"));
            } else {
                setError(message || t("phantomError"));
            }
        } finally {
            setBusy("");
        }
    };

    const handleRevoke = async (deviceId: string) => {
        setBusy(`revoke:${deviceId}`);
        setError("");
        try {
            await revokeAirDevice(deviceId);
            setSession(null);
            setSessionStatus("pending");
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

                <Divider/>

                <Typography.Title level={5}>{t("phantomDevice")}</Typography.Title>
                {!activeDevices.length && (
                    enrollment ? (
                        <Card size="small" style={{background: "rgba(22, 119, 255, 0.04)"}}>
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
                            <Typography.Paragraph type="secondary" style={{marginTop: 4, marginBottom: 0}}>
                                {t("phantomCodeAutoRefresh")}
                            </Typography.Paragraph>
                        </Card>
                    ) : (
                        <Space>
                            <Spin size="small"/>
                            <Typography.Text type="secondary">{t("phantomCodeLoading")}</Typography.Text>
                        </Space>
                    )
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
                                <Space wrap>
                                    <Popconfirm
                                        title={t("phantomRestartConfirm")}
                                        okText={t("Yes")}
                                        cancelText={t("cancel")}
                                        disabled={!online}
                                        onConfirm={() => handleCommand(device, "restart")}
                                    >
                                        <Button size="small" icon={<RedoOutlined/>} disabled={!online}
                                                loading={busy === `command:${device.id}:restart`}>
                                            {t("phantomRestart")}
                                        </Button>
                                    </Popconfirm>
                                    <Popconfirm
                                        title={t("phantomStopConfirm")}
                                        okText={t("Yes")}
                                        cancelText={t("cancel")}
                                        okButtonProps={{danger: true}}
                                        disabled={!online}
                                        onConfirm={() => handleCommand(device, "stop")}
                                    >
                                        <Button danger size="small" icon={<PoweroffOutlined/>} disabled={!online}
                                                loading={busy === `command:${device.id}:stop`}>
                                            {t("phantomStop")}
                                        </Button>
                                    </Popconfirm>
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
                                </Space>
                            </div>
                        </Card>
                    );
                })}
                {commandSent && (
                    <Alert type="success" showIcon message={commandSent} style={{marginBottom: 8}}/>
                )}

                <Divider/>

                <Typography.Title level={5}>{t("phantomViewerTitle")}</Typography.Title>
                {!primaryDevice ? (
                    <Typography.Text type="secondary">{t("phantomNoDevice")}</Typography.Text>
                ) : !webEnabled ? (
                    <Alert type="info" showIcon message={t("phantomViewerOverlayOnly")}
                           description={t("phantomViewerModeHint")}/>
                ) : !session ? (
                    <Space>
                        <Spin size="small"/>
                        <Typography.Text type="secondary">{t("phantomViewerAuto")}</Typography.Text>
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
                                    <Button icon={<ReloadOutlined/>} loading={busy === "close"}
                                            onClick={handleRefreshViewer}>
                                        {t("phantomRefreshQr")}
                                    </Button>
                                </Space>
                                <Typography.Text type="secondary">
                                    {t("phantomViewerActualMode")}: {actualMode}
                                </Typography.Text>
                            </Space>
                        </Space>
                    </Card>
                )}
                <Divider/>

                <Typography.Title level={5}>{t("phantomSettingsTitle")}</Typography.Title>
                {!primaryDevice ? (
                    <Typography.Text type="secondary">{t("phantomNoDeviceSettings")}</Typography.Text>
                ) : (
                    <Form form={form} layout="vertical">
                        <Form.Item name="output_mode" label={t("phantomModeTitle")}>
                            <Radio.Group optionType="button" buttonStyle="solid">
                                <Radio.Button value="overlay">{t("phantomModeOverlay")}</Radio.Button>
                                <Radio.Button value="web">{t("phantomModeWeb")}</Radio.Button>
                                <Radio.Button value="both">{t("phantomModeBoth")}</Radio.Button>
                            </Radio.Group>
                        </Form.Item>
                        <Form.Item name="language" label={t("phantomLanguage")}>
                            <Radio.Group optionType="button">
                                <Radio.Button value="auto">{t("phantomLanguageAuto")}</Radio.Button>
                                <Radio.Button value="ru">RU</Radio.Button>
                                <Radio.Button value="en">EN</Radio.Button>
                                <Radio.Button value="es">ES</Radio.Button>
                            </Radio.Group>
                        </Form.Item>
                        <Form.Item name="debug" label={t("phantomDebugMode")} valuePropName="checked">
                            <Switch/>
                        </Form.Item>

                        <Typography.Text strong>{t("phantomHotkeysTitle")}</Typography.Text>
                        <div style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                            gap: 12,
                            marginTop: 8,
                        }}>
                            {hotkeyFields.map(field => (
                                <Form.Item key={field.key} name={["hotkeys", field.key]} label={t(field.label)}
                                           style={{marginBottom: 0}}>
                                    <Input placeholder={field.value} allowClear/>
                                </Form.Item>
                            ))}
                        </div>

                        <Space style={{marginTop: 16}} wrap>
                            <Button type="primary" loading={busy === "settings"} onClick={handleSaveSettings}>
                                {t("phantomSave")}
                            </Button>
                            <Typography.Text type="secondary">{t("phantomSavedRestart")}</Typography.Text>
                        </Space>
                        {settingsSaved && (
                            <Alert type="success" showIcon message={t("phantomSettingsSaved")}
                                   style={{marginTop: 12}}/>
                        )}
                    </Form>
                )}

            </Spin>
        </Card>
    );
}
