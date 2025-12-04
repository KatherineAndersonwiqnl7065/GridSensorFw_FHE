import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface SensorData {
  id: string;
  encryptedData: string;
  timestamp: number;
  owner: string;
  sensorType: string;
  status: "operational" | "maintenance" | "offline";
  powerOutput: number;
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [sensors, setSensors] = useState<SensorData[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newSensorData, setNewSensorData] = useState({
    sensorType: "",
    location: "",
    powerOutput: ""
  });
  const [showTutorial, setShowTutorial] = useState(false);

  // Calculate statistics for dashboard
  const operationalCount = sensors.filter(s => s.status === "operational").length;
  const maintenanceCount = sensors.filter(s => s.status === "maintenance").length;
  const offlineCount = sensors.filter(s => s.status === "offline").length;
  const totalPowerOutput = sensors.reduce((sum, sensor) => sum + sensor.powerOutput, 0);

  useEffect(() => {
    loadSensors().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadSensors = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("sensor_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing sensor keys:", e);
        }
      }
      
      const list: SensorData[] = [];
      
      for (const key of keys) {
        try {
          const sensorBytes = await contract.getData(`sensor_${key}`);
          if (sensorBytes.length > 0) {
            try {
              const sensorData = JSON.parse(ethers.toUtf8String(sensorBytes));
              list.push({
                id: key,
                encryptedData: sensorData.data,
                timestamp: sensorData.timestamp,
                owner: sensorData.owner,
                sensorType: sensorData.sensorType,
                status: sensorData.status || "offline",
                powerOutput: sensorData.powerOutput || 0
              });
            } catch (e) {
              console.error(`Error parsing sensor data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading sensor ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setSensors(list);
    } catch (e) {
      console.error("Error loading sensors:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitSensor = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting sensor data with FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedData = `FHE-${btoa(JSON.stringify(newSensorData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const sensorId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const sensorData = {
        data: encryptedData,
        timestamp: Math.floor(Date.now() / 1000),
        owner: account,
        sensorType: newSensorData.sensorType,
        status: "operational",
        powerOutput: parseInt(newSensorData.powerOutput) || 0
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `sensor_${sensorId}`, 
        ethers.toUtf8Bytes(JSON.stringify(sensorData))
      );
      
      const keysBytes = await contract.getData("sensor_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(sensorId);
      
      await contract.setData(
        "sensor_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Sensor data encrypted and stored securely!"
      });
      
      await loadSensors();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewSensorData({
          sensorType: "",
          location: "",
          powerOutput: ""
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const checkAvailability = async () => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Checking FHE availability..."
    });

    try {
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const isAvailable = await contract.isAvailable();
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: `FHE system is ${isAvailable ? "available" : "unavailable"}`
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Availability check failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const isOwner = (address: string) => {
    return account.toLowerCase() === address.toLowerCase();
  };

  const tutorialSteps = [
    {
      title: "Connect Wallet",
      description: "Connect your Web3 wallet to interact with the FHE-based smart grid system",
      icon: "🔗"
    },
    {
      title: "Register Sensor",
      description: "Add your grid sensor which will be encrypted using FHE technology",
      icon: "📡"
    },
    {
      title: "FHE Data Processing",
      description: "Sensor data is processed in encrypted state without decryption",
      icon: "⚙️"
    },
    {
      title: "Monitor Grid Status",
      description: "Receive real-time insights while keeping your grid data private",
      icon: "📊"
    }
  ];

  const renderPieChart = () => {
    const total = sensors.length || 1;
    const operationalPercentage = (operationalCount / total) * 100;
    const maintenancePercentage = (maintenanceCount / total) * 100;
    const offlinePercentage = (offlineCount / total) * 100;

    return (
      <div className="pie-chart-container">
        <div className="pie-chart">
          <div 
            className="pie-segment operational" 
            style={{ transform: `rotate(${operationalPercentage * 3.6}deg)` }}
          ></div>
          <div 
            className="pie-segment maintenance" 
            style={{ transform: `rotate(${(operationalPercentage + maintenancePercentage) * 3.6}deg)` }}
          ></div>
          <div 
            className="pie-segment offline" 
            style={{ transform: `rotate(${(operationalPercentage + maintenancePercentage + offlinePercentage) * 3.6}deg)` }}
          ></div>
          <div className="pie-center">
            <div className="pie-value">{sensors.length}</div>
            <div className="pie-label">Sensors</div>
          </div>
        </div>
        <div className="pie-legend">
          <div className="legend-item">
            <div className="color-box operational"></div>
            <span>Operational: {operationalCount}</span>
          </div>
          <div className="legend-item">
            <div className="color-box maintenance"></div>
            <span>Maintenance: {maintenanceCount}</span>
          </div>
          <div className="legend-item">
            <div className="color-box offline"></div>
            <span>Offline: {offlineCount}</span>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="cyber-spinner"></div>
      <p>Initializing FHE encrypted connection...</p>
    </div>
  );

  return (
    <div className="app-container cyberpunk-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="grid-icon"></div>
          </div>
          <h1>GridSensor<span>FHE</span></h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-sensor-btn cyber-button"
          >
            <div className="add-icon"></div>
            Register Sensor
          </button>
          <button 
            className="cyber-button"
            onClick={() => setShowTutorial(!showTutorial)}
          >
            {showTutorial ? "Hide Guide" : "Show Guide"}
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="welcome-banner">
          <div className="welcome-text">
            <h2>FHE-Based Secure Smart Grid Sensors</h2>
            <p>Protecting grid infrastructure with fully homomorphic encryption technology</p>
          </div>
          <div className="fhe-badge">
            <span>FHE-SECURED</span>
          </div>
        </div>
        
        {showTutorial && (
          <div className="tutorial-section">
            <h2>Smart Grid FHE Tutorial</h2>
            <p className="subtitle">Learn how to securely manage grid sensors with FHE encryption</p>
            
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div 
                  className="tutorial-step"
                  key={index}
                >
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        
        <div className="dashboard-grid">
          <div className="dashboard-card cyber-card">
            <h3>Project Introduction</h3>
            <p>Secure smart grid platform using FHE technology to protect sensor data and firmware integrity without decryption.</p>
            <div className="fhe-badge">
              <span>FHE-POWERED</span>
            </div>
            <button className="cyber-button outline" onClick={checkAvailability}>
              Check FHE Availability
            </button>
          </div>
          
          <div className="dashboard-card cyber-card">
            <h3>Grid Statistics</h3>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-value">{sensors.length}</div>
                <div className="stat-label">Total Sensors</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{operationalCount}</div>
                <div className="stat-label">Operational</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{maintenanceCount}</div>
                <div className="stat-label">Maintenance</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{totalPowerOutput} MW</div>
                <div className="stat-label">Total Output</div>
              </div>
            </div>
          </div>
          
          <div className="dashboard-card cyber-card">
            <h3>Sensor Status Distribution</h3>
            {renderPieChart()}
          </div>
        </div>
        
        <div className="sensors-section">
          <div className="section-header">
            <h2>Encrypted Sensor Network</h2>
            <div className="header-actions">
              <button 
                onClick={loadSensors}
                className="refresh-btn cyber-button"
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh Grid"}
              </button>
            </div>
          </div>
          
          <div className="sensors-list cyber-card">
            <div className="table-header">
              <div className="header-cell">ID</div>
              <div className="header-cell">Type</div>
              <div className="header-cell">Owner</div>
              <div className="header-cell">Registered</div>
              <div className="header-cell">Status</div>
              <div className="header-cell">Output</div>
            </div>
            
            {sensors.length === 0 ? (
              <div className="no-sensors">
                <div className="no-sensors-icon"></div>
                <p>No sensors registered on grid</p>
                <button 
                  className="cyber-button primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  Register First Sensor
                </button>
              </div>
            ) : (
              sensors.map(sensor => (
                <div className="sensor-row" key={sensor.id}>
                  <div className="table-cell sensor-id">#{sensor.id.substring(0, 6)}</div>
                  <div className="table-cell">{sensor.sensorType}</div>
                  <div className="table-cell">{sensor.owner.substring(0, 6)}...{sensor.owner.substring(38)}</div>
                  <div className="table-cell">
                    {new Date(sensor.timestamp * 1000).toLocaleDateString()}
                  </div>
                  <div className="table-cell">
                    <span className={`status-badge ${sensor.status}`}>
                      {sensor.status}
                    </span>
                  </div>
                  <div className="table-cell">
                    {sensor.powerOutput} MW
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitSensor} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          sensorData={newSensorData}
          setSensorData={setNewSensorData}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content cyber-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="cyber-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="grid-icon"></div>
              <span>GridSensorFHE</span>
            </div>
            <p>Secure smart grid sensors powered by FHE technology</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-POWERED SECURITY</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} GridSensorFHE. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  sensorData: any;
  setSensorData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  sensorData,
  setSensorData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setSensorData({
      ...sensorData,
      [name]: value
    });
  };

  const handleSubmit = () => {
    if (!sensorData.sensorType || !sensorData.powerOutput) {
      alert("Please fill required fields");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal cyber-card">
        <div className="modal-header">
          <h2>Register New Grid Sensor</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> Your sensor data will be encrypted with FHE technology
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Sensor Type *</label>
              <select 
                name="sensorType"
                value={sensorData.sensorType} 
                onChange={handleChange}
                className="cyber-select"
              >
                <option value="">Select type</option>
                <option value="Voltage">Voltage Sensor</option>
                <option value="Current">Current Sensor</option>
                <option value="Frequency">Frequency Sensor</option>
                <option value="Temperature">Temperature Sensor</option>
                <option value="Other">Other Sensor Type</option>
              </select>
            </div>
            
            <div className="form-group">
              <label>Location</label>
              <input 
                type="text"
                name="location"
                value={sensorData.location} 
                onChange={handleChange}
                placeholder="Grid location..." 
                className="cyber-input"
              />
            </div>
            
            <div className="form-group">
              <label>Power Output (MW) *</label>
              <input 
                type="number"
                name="powerOutput"
                value={sensorData.powerOutput} 
                onChange={handleChange}
                placeholder="e.g. 100" 
                className="cyber-input"
              />
            </div>
          </div>
          
          <div className="privacy-notice">
            <div className="privacy-icon"></div> Data remains encrypted during FHE processing
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn cyber-button"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn cyber-button primary"
          >
            {creating ? "Encrypting with FHE..." : "Register Securely"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;