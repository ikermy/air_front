import {GrServices} from "react-icons/gr";
import React, {useState} from "react";
import {Button, Dropdown, Popconfirm, Spin} from 'antd';
import {PlusOutlined, DownOutlined, PhoneOutlined, DeleteOutlined, LaptopOutlined} from '@ant-design/icons';
import {useTranslation} from 'react-i18next';
import {showNotification, showErrorNotification} from "../../hotification/showNotification";
import {AvailableServicesList, AddService as AddServiceAPI, DelService} from "./serviceUtils";
import {checkServiceAvailable} from "./LeadHunter/leadUtils.js";
import {LeadHunterService} from "./addLeadHunter";
import {useEffect} from "react";
import {FaPersonCirclePlus } from "react-icons/fa6";
import {VoiceCallService} from "./VoiceCallService";
import {PhantomService} from "./PhantomService";

// Компонент кнопки добавления сервиса
const AddServiceButton = ({availableServices, onServiceSelect}) => {
    const {t} = useTranslation();
    const items = availableServices.map((service) => ({
        key: service.key,
        icon: service.icon,
        label: service.label,
    }));
    const handleMenuClick = ({key}) => {
        onServiceSelect(key);
    };
    return (
        <Dropdown
            menu={{
                items,
                onClick: handleMenuClick,
            }}
            trigger={["click"]}
        >
            <Button
                style={{
                    color: "black",
                }}
                type="primary"
                icon={<PlusOutlined/>}
            >
                {t("serviceAddButton") || "Добавить сервис"} <DownOutlined/>
            </Button>
        </Dropdown>
    );
};

export function CreateService() {
    const {t} = useTranslation();
    const [isServiceAdded, setIsServiceAdded] = useState(false);
    const [isVoiceCallAdded, setIsVoiceCallAdded] = useState(false);
    const [isPhantomAdded, setIsPhantomAdded] = useState(false);
    const [isInitialLoading, setIsInitialLoading] = useState(true);
    const [isAddingService, setIsAddingService] = useState(false);
    // Доступные сервисы для добавления
    const [availableServices, setAvailableServices] = useState([
        {
            key: "leadhunter",
            label: t("leadHunterService") || "Лидогенератор",
            // icon: <GrServices/>,
            icon: <FaPersonCirclePlus  />,
        },
        {
            key: "voice-call",
            label: t("voiceCallService") || "Voice calls",
            icon: <PhoneOutlined />,
        },
        {
            key: "phantom",
            label: t("phantomService") || "Phantom",
            icon: <LaptopOutlined />,
        },
    ]);

    // Проверка доступных сервисов при монтировании компонента
    useEffect(() => {
        const checkAvailableServices = async () => {
            try {
                const response = await AvailableServicesList();
                if (!response.ok) return;

                const data = await response.json();
                if (Array.isArray(data.services) && data.services.includes('lead-haunter')) {
                    // Проверяем доступность сервиса перед добавлением
                    const isAvailable = await checkServiceAvailable();
                    if (isAvailable) {
                        const addResp = await AddServiceAPI( "lead-haunter");
                        if (addResp.ok) {
                            setIsServiceAdded(true);
                            setAvailableServices(prev => prev.filter(s => s.key !== 'leadhunter'));
                            showNotification(
                                t("success") || 'Успешно',
                                t("serviceAdded") || 'Сервис успешно добавлен'
                            );
                        }
                    }
                }
                if (Array.isArray(data.services) && data.services.includes('voice-call')) {
                    setIsVoiceCallAdded(true);
                    setAvailableServices(prev => prev.filter(s => s.key !== 'voice-call'));
                }
                if (Array.isArray(data.services) && data.services.includes('phantom')) {
                    setIsPhantomAdded(true);
                    setAvailableServices(prev => prev.filter(s => s.key !== 'phantom'));
                }
                // Если lead-haunter НЕ найден на сервере, НЕ удаляем его из списка
                // Оставляем возможность добавить вручную через кнопку
            } catch (error) {
                // В случае ошибки оставляем список сервисов как есть
            } finally {
                setIsInitialLoading(false);
            }
        };

        checkAvailableServices();
    }, [t]);

    // Обработчик удаления сервиса
    const handleServiceDeleted = (service = "lead-haunter") => {
        if (service === "lead-haunter") setIsServiceAdded(false);
        if (service === "voice-call") setIsVoiceCallAdded(false);
        if (service === "phantom") setIsPhantomAdded(false);
        const restoredByService = {
            "lead-haunter": { key: "leadhunter", label: t("leadHunterService") || "Лидогенератор", icon: <FaPersonCirclePlus /> },
            "voice-call": { key: "voice-call", label: t("voiceCallService") || "Voice calls", icon: <PhoneOutlined /> },
            "phantom": { key: "phantom", label: t("phantomService") || "Phantom", icon: <LaptopOutlined /> },
        };
        const restored = restoredByService[service];
        if (!restored) return;
        setAvailableServices(prev => prev.some(item => item.key === restored.key) ? prev : [...prev, restored]);
    };

    const deleteService = async (service) => {
        try {
            const response = await DelService(service);
            if (!response.ok) throw new Error("delete failed");
            handleServiceDeleted(service);
            showNotification(t("success") || "Успешно", t("serviceDeleted") || "Сервис успешно удалён");
        } catch {
            showErrorNotification(t("error") || "Ошибка", t("serviceDeleteError") || "Не удалось удалить сервис");
        }
    };

    // Обработчик выбора сервиса из списка
    const handleServiceSelect = async (key) => {
        if (key === "leadhunter") {
            setIsAddingService(true);
            try {
                const isAvailable = await checkServiceAvailable();
                if (!isAvailable) {
                    showErrorNotification(
                        t("notifVerificationError") || 'Ошибка',
                        t("leadHunterUnavailable") || 'Сервис Lead Hunter недоступен'
                    );
                    return;
                }
                const addResp = await AddServiceAPI("lead-haunter");
                if (addResp.ok) {
                    setIsServiceAdded(true);
                    setAvailableServices(prev => prev.filter(s => s.key !== 'leadhunter'));
                    showNotification(
                        t("success") || 'Успешно',
                        t("serviceAdded") || 'Сервис успешно добавлен'
                    );
                }
            } catch (error) {
                showErrorNotification(
                    t("error") || 'Ошибка',
                    t("serviceCheckError") || 'Ошибка при проверке сервиса'
                );
            } finally {
                setIsAddingService(false);
            }
        } else if (key === "voice-call") {
            setIsAddingService(true);
            try {
                const addResp = await AddServiceAPI("voice-call");
                if (addResp.ok) {
                    setIsVoiceCallAdded(true);
                    setAvailableServices(prev => prev.filter(s => s.key !== "voice-call"));
                    showNotification(t("success") || "Успешно", t("serviceAdded") || "Сервис успешно добавлен");
                }
            } catch (error) {
                showErrorNotification(t("error") || "Ошибка", t("serviceCheckError") || "Ошибка при проверке сервиса");
            } finally {
                setIsAddingService(false);
            }
        } else if (key === "phantom") {
            setIsAddingService(true);
            try {
                const addResp = await AddServiceAPI("phantom");
                if (addResp.ok) {
                    setIsPhantomAdded(true);
                    setAvailableServices(prev => prev.filter(s => s.key !== "phantom"));
                    showNotification(t("success") || "Успешно", t("serviceAdded") || "Сервис успешно добавлен");
                } else {
                    showErrorNotification(t("error") || "Ошибка", t("serviceAddError") || "Не удалось добавить сервис");
                }
            } catch (error) {
                showErrorNotification(t("error") || "Ошибка", t("serviceCheckError") || "Ошибка при проверке сервиса");
            } finally {
                setIsAddingService(false);
            }
        }
    };

    return (
        <>
            <Spin spinning={isInitialLoading} size="large">
                <div className="create-model-container">
                    {availableServices.length > 0 && (
                        <>
                            <div className="section-title">
                                <GrServices />
                                {t("devServices") || "Сервисы"}
                            </div>
                            <div className="section-description">
                                {t("servicesDescription") || "Активируйте и управляйте различными сервисами для расширения функционала вашего агента."}
                            </div>
                            <div style={{marginBottom: 16}}>
                                <AddServiceButton
                                    availableServices={availableServices}
                                    onServiceSelect={handleServiceSelect}
                                />
                            </div>
                        </>
                    )}

                    {isServiceAdded && !isAddingService && (
                        <div>
                            <div className="section-title logs-header">
                                <FaPersonCirclePlus  />
                                {t("serviceTitle") || "Лидогенератор"}
                            </div>
                            <div className="section-description">
                                {t("serviceDescription") || "Сервис поиска лидов через мессенджеры с помощью AI агента."}
                            </div>

                            <LeadHunterService onServiceDeleted={handleServiceDeleted}/>
                        </div>
                    )}

                    {isServiceAdded && isAddingService && (
                        <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '200px' }}>
                            <Spin spinning={true} size="large" />
                        </div>
                    )}

                    {isVoiceCallAdded && (
                        <div style={{ marginTop: 24, position: "relative" }}>
                            <Popconfirm
                                title={t("serviceDelete") || "Удалить сервис?"}
                                description={t("serviceDeleteConfirmText") || "Вы уверены, что хотите удалить сервис?"}
                                okText={t("Yes") || "Да"}
                                cancelText={t("cancel") || "Отмена"}
                                okButtonProps={{
                                    style: {
                                        color: "black",
                                    },
                                    className: 'no-hover-text',
                                }}
                                onConfirm={() => deleteService("voice-call")}
                            >
                                <div
                                    title={t("serviceDelete") || "Удалить сервис"}
                                    style={{ position: "absolute", top: 0, right: 0, cursor: "pointer", fontSize: 20, color: "#ff4d4f", zIndex: 10, padding: 8, borderRadius: 4, transition: "all 0.3s" }}
                                    onMouseEnter={(event) => { event.currentTarget.style.backgroundColor = "#fff1f0"; event.currentTarget.style.transform = "scale(1.1)"; }}
                                    onMouseLeave={(event) => { event.currentTarget.style.backgroundColor = "transparent"; event.currentTarget.style.transform = "scale(1)"; }}
                                >
                                    <DeleteOutlined />
                                </div>
                            </Popconfirm>
                            <VoiceCallService />
                        </div>
                    )}

                    {isPhantomAdded && (
                        <div style={{ marginTop: 24, position: "relative" }}>
                            <Popconfirm
                                title={t("serviceDelete") || "Удалить сервис?"}
                                description={t("phantomDeleteConfirm") || "Устройства Phantom будут отозваны. Продолжить?"}
                                okText={t("Yes") || "Да"}
                                cancelText={t("cancel") || "Отмена"}
                                okButtonProps={{
                                    danger: true,
                                    style: {
                                        color: "black",
                                    },
                                }}
                                onConfirm={() => deleteService("phantom")}
                            >
                                <div
                                    title={t("serviceDelete") || "Удалить сервис"}
                                    style={{ position: "absolute", top: 0, right: 0, cursor: "pointer", fontSize: 20, color: "#ff4d4f", zIndex: 10, padding: 8, borderRadius: 4, transition: "all 0.3s" }}
                                    onMouseEnter={(event) => { event.currentTarget.style.backgroundColor = "#fff1f0"; event.currentTarget.style.transform = "scale(1.1)"; }}
                                    onMouseLeave={(event) => { event.currentTarget.style.backgroundColor = "transparent"; event.currentTarget.style.transform = "scale(1)"; }}
                                >
                                    <DeleteOutlined />
                                </div>
                            </Popconfirm>
                            <PhantomService />
                        </div>
                    )}
                </div>
            </Spin>
        </>
    );
}
